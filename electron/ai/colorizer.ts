import { app } from 'electron';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import * as ort from 'onnxruntime-node';

export interface ColorizerStatus {
  installed: boolean;
  modelPath: string;
  modelDir: string;
}

export interface ColorizeProgress {
  percent: number;
  stage: string;
}

let cachedSession: ort.InferenceSession | null = null;

export function getColorizerDir(): string {
  const dir = path.join(app.getPath('userData'), 'models', 'ddcolor');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getColorizerModelPath(): string {
  return path.join(getColorizerDir(), 'ddcolor.onnx');
}

export function getColorizerStatus(): ColorizerStatus {
  const modelDir = getColorizerDir();
  const modelPath = getColorizerModelPath();
  const installed = fs.existsSync(modelPath) && fs.statSync(modelPath).size > 10_000_000;
  return { installed, modelPath, modelDir };
}

export function importLocalColorizerModel(sourceFilePath: string): ColorizerStatus {
  const destPath = getColorizerModelPath();
  fs.copyFileSync(sourceFilePath, destPath);
  cachedSession = null;
  return getColorizerStatus();
}

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function linearToSrgb(v: number): number {
  const clamped = Math.max(0, Math.min(1, v));
  const s = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.round(Math.max(0, Math.min(255, s * 255)));
}

function rgbToL(r: number, g: number, b: number): number {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);
  const y = 0.2126729 * lr + 0.7151522 * lg + 0.0721750 * lb;
  const fy = y > 0.008856 ? Math.cbrt(y) : 7.787 * y + 16 / 116;
  return 116 * fy - 16;
}

function labToRgb(L: number, a: number, b: number): [number, number, number] {
  const fy = (L + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - b / 200;

  const invF = (t: number) => (t > 0.206893 ? t * t * t : (t - 16 / 116) / 7.787);

  const x = 0.95047 * invF(fx);
  const y = 1.0 * invF(fy);
  const z = 1.08883 * invF(fz);

  const lr = 3.2404542 * x - 1.5371385 * y - 0.4985314 * z;
  const lg = -0.9692660 * x + 1.8760108 * y + 0.0415560 * z;
  const lb = 0.0556434 * x - 0.2040259 * y + 1.0572252 * z;

  return [linearToSrgb(lr), linearToSrgb(lg), linearToSrgb(lb)];
}

async function getSession(): Promise<ort.InferenceSession> {
  if (cachedSession) return cachedSession;
  const { installed, modelPath } = getColorizerStatus();
  if (!installed) {
    throw new Error('DDColorモデル（ddcolor.onnx）が未導入です。');
  }
  cachedSession = await ort.InferenceSession.create(modelPath, {
    executionProviders: ['cpu'],
    enableCpuMemArena: false,
    enableMemPattern: false,
    graphOptimizationLevel: 'basic',
    intraOpNumThreads: 4,
  });
  return cachedSession;
}

export async function runDDColor(
  imageDataBase64: string,
  onProgress?: (p: ColorizeProgress) => void
): Promise<{ outputPath: string; width: number; height: number }> {
  onProgress?.({ percent: 10, stage: 'AIカラー化モデルを読み込み中...' });
  const session = await getSession();

  const clean = imageDataBase64.replace(/^data:image\/\w+;base64,/, '');
  const inputBuffer = Buffer.from(clean, 'base64');

  onProgress?.({ percent: 25, stage: '画像を解析・前処理中...' });
  const orig = await sharp(inputBuffer)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width: origW, height: origH } = orig.info;
  const origData = orig.data;

  const modelSize = 512;
  const resized = await sharp(inputBuffer)
    .removeAlpha()
    .resize(modelSize, modelSize, { fit: 'fill' })
    .raw()
    .toBuffer();

  // 実測仕様: 0.0..1.0 のグレースケール RGB 3ch 入力
  const hw = modelSize * modelSize;
  const floatInput = new Float32Array(3 * hw);
  for (let i = 0; i < hw; i++) {
    const L = rgbToL(resized[i * 3], resized[i * 3 + 1], resized[i * 3 + 2]);
    const [gr] = labToRgb(L, 0, 0);
    const v = gr / 255;
    floatInput[i] = v;
    floatInput[hw + i] = v;
    floatInput[2 * hw + i] = v;
  }

  onProgress?.({ percent: 50, stage: 'AIが自然な色彩を推定中...' });
  const inputName = session.inputNames[0];
  const inputTensor = new ort.Tensor('float32', floatInput, [1, 3, modelSize, modelSize]);
  const outputs = await session.run({ [inputName]: inputTensor });

  const outTensor = outputs[session.outputNames[0]];
  const abData = outTensor.data as Float32Array;
  const outH = outTensor.dims[2] || modelSize;
  const outW = outTensor.dims[3] || modelSize;
  const outHW = outH * outW;

  onProgress?.({ percent: 80, stage: '元の高解像度データと色を合成中...' });

  const outRgb = Buffer.alloc(origW * origH * 3);
  for (let y = 0; y < origH; y++) {
    const fy = ((y + 0.5) * outH) / origH - 0.5;
    const y0 = Math.max(0, Math.min(outH - 1, Math.floor(fy)));
    const y1 = Math.max(0, Math.min(outH - 1, y0 + 1));
    const wy = Math.max(0, Math.min(1, fy - y0));

    for (let x = 0; x < origW; x++) {
      const fx = ((x + 0.5) * outW) / origW - 0.5;
      const x0 = Math.max(0, Math.min(outW - 1, Math.floor(fx)));
      const x1 = Math.max(0, Math.min(outW - 1, x0 + 1));
      const wx = Math.max(0, Math.min(1, fx - x0));

      const i00 = y0 * outW + x0;
      const i10 = y0 * outW + x1;
      const i01 = y1 * outW + x0;
      const i11 = y1 * outW + x1;

      const a =
        (abData[i00] * (1 - wx) + abData[i10] * wx) * (1 - wy) +
        (abData[i01] * (1 - wx) + abData[i11] * wx) * wy;
      const b =
        (abData[outHW + i00] * (1 - wx) + abData[outHW + i10] * wx) * (1 - wy) +
        (abData[outHW + i01] * (1 - wx) + abData[outHW + i11] * wx) * wy;

      const idx = (y * origW + x) * 3;
      const L = rgbToL(origData[idx], origData[idx + 1], origData[idx + 2]);
      const [rr, rg, rb] = labToRgb(L, a, b);

      outRgb[idx] = rr;
      outRgb[idx + 1] = rg;
      outRgb[idx + 2] = rb;
    }
  }

  const tempDir = path.join(app.getPath('temp'), 'kiroku');
  fs.mkdirSync(tempDir, { recursive: true });
  const outputPath = path.join(tempDir, `colorized_${Date.now()}.png`);

  await sharp(outRgb, { raw: { width: origW, height: origH, channels: 3 } })
    .png()
    .toFile(outputPath);

  onProgress?.({ percent: 100, stage: 'カラー化が完了しました' });
  return { outputPath, width: origW, height: origH };
}
