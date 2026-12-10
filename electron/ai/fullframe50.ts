import { app } from 'electron';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

export interface FullFrameProgress {
  percent: number;
  stage: string;
}

export async function isMonochromeImage(imageDataBase64: string): Promise<boolean> {
  const clean = imageDataBase64.replace(/^data:image\/\w+;base64,/, '');
  const buf = Buffer.from(clean, 'base64');
  const { data } = await sharp(buf)
    .resize(160, 160, { fit: 'inside' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  let chromaSum = 0;
  let count = 0;
  for (let i = 0; i < data.length; i += 3) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    // 強い色味ではなく単一色相のセピア調も検知するため、R-B差とG-B差の平均を見る
    const diff = mx - mn;
    const isSepiaLike = r >= g && g >= b && (r - g) < 32 && (g - b) < 38;
    chromaSum += isSepiaLike ? diff * 0.25 : diff;
    count++;
  }
  const avgChroma = count > 0 ? chromaSum / count : 0;
  return avgChroma < 14;
}

export async function prepareForFullFrameUpscale(imageDataBase64: string): Promise<string> {
  const clean = imageDataBase64.replace(/^data:image\/\w+;base64,/, '');
  const buf = Buffer.from(clean, 'base64');
  const meta = await sharp(buf).metadata();
  const maxDim = Math.max(meta.width || 0, meta.height || 0);
  // 適度な解像度からReal-ESRGAN 2xで再構成すると最新AI写真風の滑らかなディテールが最大化される
  if (maxDim > 1400) {
    const resized = await sharp(buf)
      .resize(1400, 1400, { fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
    return `data:image/png;base64,${resized.toString('base64')}`;
  }
  return imageDataBase64;
}

export async function applyFullFrame50Look(
  inputImagePath: string,
  onProgress?: (p: FullFrameProgress) => void
): Promise<{ outputPath: string; width: number; height: number }> {
  onProgress?.({ percent: 74, stage: '50mm f/1.4 光学ディテール＆HDRトーンを構築中...' });

  const baseMeta = await sharp(inputImagePath).metadata();
  let targetW = baseMeta.width || 1600;
  let targetH = baseMeta.height || 1200;
  const maxOut = 2800;
  if (Math.max(targetW, targetH) > maxOut) {
    const ratio = maxOut / Math.max(targetW, targetH);
    targetW = Math.round(targetW * ratio);
    targetH = Math.round(targetH * ratio);
  }

  // 1. シャープ＆高ダイナミックレンジ層（最新フルサイズ機風の抜けとマイクロコントラスト）
  const sharpBuf = await sharp(inputImagePath)
    .resize(targetW, targetH, { fit: 'fill' })
    .removeAlpha()
    .clahe({ width: Math.max(32, Math.round(targetW / 12)), height: Math.max(32, Math.round(targetH / 12)), maxSlope: 3 })
    .modulate({ brightness: 1.03, saturation: 1.24 })
    .sharpen({ sigma: 1.25, m1: 1.35, m2: 2.6 })
    .raw()
    .toBuffer();

  onProgress?.({ percent: 84, stage: '50mm開放ボケ＆玉ボケ深度マップを合成中...' });

  // 2. 50mm f/1.4 中間ボケ層 & 深いクリーミーボケ層（ハイライト玉ボケ強調）
  const midSigma = Math.max(3.5, Math.min(10, targetW * 0.0042));
  const deepSigma = Math.max(11, Math.min(26, targetW * 0.0125));

  const midBlurBuf = await sharp(sharpBuf, {
    raw: { width: targetW, height: targetH, channels: 3 },
  })
    .blur(midSigma)
    .raw()
    .toBuffer();

  const deepBlurBuf = await sharp(sharpBuf, {
    raw: { width: targetW, height: targetH, channels: 3 },
  })
    .linear(1.06, -4)
    .blur(deepSigma)
    .raw()
    .toBuffer();

  // 3. ピクセル単位で50mm f/1.4 被写界深度＋AIポートレート調カラーグレーディング＋光学ビネット合成
  const outBuf = Buffer.allocUnsafe(targetW * targetH * 3);

  // S字トーンカーブLUT（暗部を締めつつ中明度とハイライトに最新AI写真風の艶を出す）
  const sCurve = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    // シグモイド＋わずかなシャドウ持ち上げ
    const lifted = x * 0.96 + 0.02;
    const s = lifted < 0.5
      ? 0.5 * Math.pow(lifted * 2, 1.18)
      : 1 - 0.5 * Math.pow((1 - lifted) * 2, 1.22);
    sCurve[i] = Math.max(0, Math.min(255, Math.round(s * 255)));
  }

  const cx = targetW * 0.5;
  const cy = targetH * 0.47;
  const rx = targetW * 0.42;
  const ry = targetH * 0.46;

  for (let y = 0; y < targetH; y++) {
    const dy = (y - cy) / ry;
    const dy2 = dy * dy;
    const rowOff = y * targetW;

    for (let x = 0; x < targetW; x++) {
      const dx = (x - cx) / rx;
      // 楕円距離（0=中央被写体、1.0以上=背景・周辺）
      const dist = Math.sqrt(dx * dx + dy2);

      const idx = (rowOff + x) * 3;
      const sr = sharpBuf[idx];
      const sg = sharpBuf[idx + 1];
      const sb = sharpBuf[idx + 2];

      const mr = midBlurBuf[idx];
      const mg = midBlurBuf[idx + 1];
      const mb = midBlurBuf[idx + 2];

      const dr = deepBlurBuf[idx];
      const dg = deepBlurBuf[idx + 1];
      const db = deepBlurBuf[idx + 2];

      // 肌色＆高エッジ（人物・主要被写体）のピント保護係数
      const isSkin =
        sr > 85 && sg > 45 && sb > 30 &&
        sr > sg && sg > sb && (sr - sb) > 18 && (sr - sg) > 6;
      const edgeDiff = (Math.abs(sr - mr) + Math.abs(sg - mg) + Math.abs(sb - mb)) / 765;
      const focusProtect = Math.min(0.62, (isSkin ? 0.42 : 0) + edgeDiff * 1.15);

      // 深度に応じた50mm開放ボケ量（中央は完全シャープ、周辺・上部ほど強くボケる）
      const topBoost = y < targetH * 0.25 ? (1 - y / (targetH * 0.25)) * 0.28 : 0;
      const rawBlur = Math.max(0, Math.min(1, (dist - 0.58) / 0.88 + topBoost));
      const blurAmt = Math.max(0, Math.min(1, rawBlur * rawBlur * (1 - focusProtect)));

      let r: number;
      let g: number;
      let b: number;
      if (blurAmt <= 0.001) {
        r = sr;
        g = sg;
        b = sb;
      } else if (blurAmt < 0.45) {
        const t = blurAmt / 0.45;
        r = sr + (mr - sr) * t;
        g = sg + (mg - sg) * t;
        b = sb + (mb - sb) * t;
      } else {
        const t = (blurAmt - 0.45) / 0.55;
        // 背景ハイライトをわずかに玉ボケっぽく持ち上げる
        const bokehGlow = Math.max(0, (dr + dg + db) / 765 - 0.68) * 34 * t;
        r = mr + (dr - mr) * t + bokehGlow;
        g = mg + (dg - mg) * t + bokehGlow;
        b = mb + (db - mb) * t + bokehGlow;
      }

      // モダンAI写真風カラーグレーディング（S字トーン＋シャドウ微ティール＋ハイライト暖艶）
      const cr = sCurve[Math.max(0, Math.min(255, Math.round(r)))];
      const cg = sCurve[Math.max(0, Math.min(255, Math.round(g)))];
      const cb = sCurve[Math.max(0, Math.min(255, Math.round(b)))];

      const luma = (0.299 * cr + 0.587 * cg + 0.114 * cb) / 255;
      const shadowW = Math.max(0, 1 - luma * 2.2);
      const highW = Math.max(0, (luma - 0.55) / 0.45);

      // 50mm f/1.4 開放特有の自然な周辺減光（ビネット）
      const vig = 1 - Math.max(0, dist - 0.85) * 0.14;

      const fr = (cr + highW * 7 - shadowW * 4) * vig;
      const fg = (cg + highW * 3 + shadowW * 2) * vig;
      const fb = (cb - highW * 4 + shadowW * 9) * vig;

      outBuf[idx] = Math.max(0, Math.min(255, Math.round(fr)));
      outBuf[idx + 1] = Math.max(0, Math.min(255, Math.round(fg)));
      outBuf[idx + 2] = Math.max(0, Math.min(255, Math.round(fb)));
    }
  }

  onProgress?.({ percent: 94, stage: '50mmフルサイズ写真を書き出し中...' });

  const tempDir = path.join(app.getPath('temp'), 'kiroku');
  fs.mkdirSync(tempDir, { recursive: true });
  const outputPath = path.join(tempDir, `colorized_ff50_${Date.now()}.png`);

  await sharp(outBuf, { raw: { width: targetW, height: targetH, channels: 3 } })
    .png({ compressionLevel: 6 })
    .toFile(outputPath);

  onProgress?.({ percent: 100, stage: '50mm フルサイズAI写真化が完了しました' });
  return { outputPath, width: targetW, height: targetH };
}
