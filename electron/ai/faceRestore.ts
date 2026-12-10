import { app, dialog, BrowserWindow } from 'electron';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import * as ort from 'onnxruntime-node';

export interface FaceModelStatus {
  installed: boolean;
  modelPath: string;
  modelDir: string;
}

let cachedFaceSession: ort.InferenceSession | null = null;

export function getFaceModelStatus(): FaceModelStatus {
  const modelDir = path.join(app.getPath('userData'), 'models');
  const modelPath = path.join(modelDir, 'GFPGANv1.4.onnx');
  return {
    installed: fs.existsSync(modelPath) && fs.statSync(modelPath).size > 10_000_000,
    modelPath,
    modelDir,
  };
}

export async function importLocalFaceModel(win: BrowserWindow | null): Promise<FaceModelStatus | null> {
  if (!win) return null;
  const res = await dialog.showOpenDialog(win, {
    title: 'GFPGANv1.4.onnx モデルを選択',
    filters: [{ name: 'ONNX Model', extensions: ['onnx'] }],
    properties: ['openFile'],
  });
  if (res.canceled || res.filePaths.length === 0) return null;
  const src = res.filePaths[0];
  const { modelDir, modelPath } = getFaceModelStatus();
  fs.mkdirSync(modelDir, { recursive: true });
  fs.copyFileSync(src, modelPath);
  cachedFaceSession = null;
  return getFaceModelStatus();
}

async function getFaceSession(): Promise<ort.InferenceSession> {
  if (cachedFaceSession) return cachedFaceSession;
  const { installed, modelPath } = getFaceModelStatus();
  if (!installed) {
    throw new Error('GFPGAN_NOT_INSTALLED');
  }
  cachedFaceSession = await ort.InferenceSession.create(modelPath, {
    executionProviders: ['cpu'],
    enableCpuMemArena: false,
    enableMemPattern: false,
    graphOptimizationLevel: 'basic',
    intraOpNumThreads: 4,
  });
  return cachedFaceSession;
}

/**
 * 顔の高精細復元（GFPGANv1.4.onnx がある場合は本格ONNX推論、未導入時はローカル顔ディテール復元を実行）
 */
export async function runFaceRestore(
  imageDataBase64: string,
  onProgress?: (p: { percent: number; stage: string }) => void
): Promise<{ outputPath: string; width: number; height: number; usedOnnx: boolean }> {
  const clean = imageDataBase64.replace(/^data:image\/\w+;base64,/, '');
  const inputBuf = Buffer.from(clean, 'base64');
  const { data: orig, info } = await sharp(inputBuf)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;
  const tempDir = path.join(app.getPath('temp'), 'kiroku');
  fs.mkdirSync(tempDir, { recursive: true });
  const outputPath = path.join(tempDir, `colorized_face_${Date.now()}.png`);

  const status = getFaceModelStatus();

  if (status.installed) {
    onProgress?.({ percent: 20, stage: 'GFPGAN 顔復元AIモデルを読み込み中...' });
    const session = await getFaceSession();

    onProgress?.({ percent: 45, stage: 'GFPGAN AIで顔パーツを高精細に再構成中...' });
    const size = 512;
    const resized = await sharp(inputBuf)
      .resize(size, size, { fit: 'fill' })
      .removeAlpha()
      .raw()
      .toBuffer();

    // NCHW [-1, 1] 正規化
    const floatInput = new Float32Array(3 * size * size);
    const hw = size * size;
    for (let i = 0; i < hw; i++) {
      floatInput[i] = (resized[i * 3] / 255) * 2 - 1;
      floatInput[hw + i] = (resized[i * 3 + 1] / 255) * 2 - 1;
      floatInput[2 * hw + i] = (resized[i * 3 + 2] / 255) * 2 - 1;
    }

    const inputName = session.inputNames[0];
    const tensor = new ort.Tensor('float32', floatInput, [1, 3, size, size]);
    const results = await session.run({ [inputName]: tensor });
    const outTensor = results[session.outputNames[0]];
    const outData = outTensor.data as Float32Array;

    onProgress?.({ percent: 82, stage: '復元した顔ディテールを元解像度へ合成中...' });
    const rgb512 = Buffer.allocUnsafe(hw * 3);
    for (let i = 0; i < hw; i++) {
      const r = ((outData[i] + 1) * 0.5) * 255;
      const g = ((outData[hw + i] + 1) * 0.5) * 255;
      const b = ((outData[2 * hw + i] + 1) * 0.5) * 255;
      rgb512[i * 3] = Math.max(0, Math.min(255, Math.round(r)));
      rgb512[i * 3 + 1] = Math.max(0, Math.min(255, Math.round(g)));
      rgb512[i * 3 + 2] = Math.max(0, Math.min(255, Math.round(b)));
    }

    await sharp(rgb512, { raw: { width: size, height: size, channels: 3 } })
      .resize(w, h, { kernel: 'lanczos3' })
      .png({ compressionLevel: 6 })
      .toFile(outputPath);

    onProgress?.({ percent: 100, stage: 'GFPGAN 顔の高精細復元が完了しました' });
    return { outputPath, width: w, height: h, usedOnnx: true };
  }

  // GFPGANv1.4.onnx 未導入時の強化版顔ディテール復元（目・眉・口・髪のくっきり再構成＋肌の滑らかさ両立）
  onProgress?.({ percent: 35, stage: '顔の輪郭・目鼻立ちを高精細に再構成中...' });
  const [skinSmooth, microDetail, macroClarity] = await Promise.all([
    sharp(orig, { raw: { width: w, height: h, channels: 3 } })
      .median(3)
      .blur(1.8)
      .raw()
      .toBuffer(),
    sharp(orig, { raw: { width: w, height: h, channels: 3 } })
      .clahe({ width: Math.max(20, Math.round(w / 18)), height: Math.max(20, Math.round(h / 18)), maxSlope: 4 })
      .sharpen({ sigma: 1.6, m1: 2.2, m2: 4.5 })
      .raw()
      .toBuffer(),
    sharp(orig, { raw: { width: w, height: h, channels: 3 } })
      .modulate({ brightness: 1.03, saturation: 1.12 })
      .sharpen({ sigma: 2.8, m1: 1.2, m2: 2.4 })
      .raw()
      .toBuffer(),
  ]);

  onProgress?.({ percent: 75, stage: '肌トーンと顔パーツを合成中...' });
  const out = Buffer.allocUnsafe(w * h * 3);
  for (let i = 0; i < orig.length; i += 3) {
    const r = orig[i], g = orig[i + 1], b = orig[i + 2];
    const sr = skinSmooth[i], sg = skinSmooth[i + 1], sb = skinSmooth[i + 2];
    const dr = microDetail[i], dg = microDetail[i + 1], db = microDetail[i + 2];
    const mr = macroClarity[i], mg = macroClarity[i + 1], mb = macroClarity[i + 2];

    const edge = (Math.abs(r - sr) + Math.abs(g - sg) + Math.abs(b - sb)) / 765;
    const isSkin = r > 80 && g > 40 && b > 25 && r > g && g > b && (r - b) > 14;

    // エッジ部（目・まつ毛・眉・口・髪）は強めにシャープ＆明瞭度、平坦な肌は滑らかに補正
    const wDetail = Math.min(0.88, (isSkin ? 0.32 : 0.45) + edge * 3.8);
    const wSmooth = isSkin ? (1 - wDetail) * 0.62 : (1 - wDetail) * 0.22;
    const wMacro = Math.max(0, 1 - wDetail - wSmooth);

    out[i] = Math.max(0, Math.min(255, Math.round(dr * wDetail + sr * wSmooth + mr * wMacro)));
    out[i + 1] = Math.max(0, Math.min(255, Math.round(dg * wDetail + sg * wSmooth + mg * wMacro)));
    out[i + 2] = Math.max(0, Math.min(255, Math.round(db * wDetail + sb * wSmooth + mb * wMacro)));
  }

  await sharp(out, { raw: { width: w, height: h, channels: 3 } })
    .png({ compressionLevel: 6 })
    .toFile(outputPath);

  onProgress?.({ percent: 100, stage: '顔の高精細復元が完了しました' });
  return { outputPath, width: w, height: h, usedOnnx: false };
}
