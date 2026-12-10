import { app } from 'electron';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

function getTempOutPath(prefix: string): string {
  const tempDir = path.join(app.getPath('temp'), 'kiroku');
  fs.mkdirSync(tempDir, { recursive: true });
  return path.join(tempDir, `colorized_${prefix}_${Date.now()}.png`);
}

function base64ToBuffer(dataUrl: string): Buffer {
  const clean = dataUrl.replace(/^data:image\/\w+;base64,/, '');
  return Buffer.from(clean, 'base64');
}

/**
 * 1. 単体ノイズ除去（解像度維持・エッジ保護＋カラーノイズ優先除去）
 */
export async function runDenoise(
  imageDataBase64: string,
  strength: number,
  onProgress?: (p: { percent: number; stage: string }) => void
): Promise<{ outputPath: string; width: number; height: number }> {
  const s = Math.max(5, Math.min(100, strength || 50)) / 100;
  onProgress?.({ percent: 15, stage: 'ノイズパターンを解析中...' });

  const inputBuf = base64ToBuffer(imageDataBase64);
  const { data: orig, info } = await sharp(inputBuf)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;

  onProgress?.({ percent: 40, stage: '輝度エッジを保護しながらノイズを除去中...' });

  // メディアン（ごま塩・ホコリノイズ）＋ソフトガウシアン（ザラつき・カラーノイズ）
  const medianSize = s > 0.6 ? 5 : 3;
  const lumaSigma = 0.6 + s * 1.6;
  const chromaSigma = 1.4 + s * 3.8;

  const [lumaSmooth, chromaSmooth] = await Promise.all([
    sharp(orig, { raw: { width: w, height: h, channels: 3 } })
      .median(medianSize)
      .blur(lumaSigma)
      .raw()
      .toBuffer(),
    sharp(orig, { raw: { width: w, height: h, channels: 3 } })
      .blur(chromaSigma)
      .raw()
      .toBuffer(),
  ]);

  onProgress?.({ percent: 75, stage: 'ディテールを再合成中...' });

  const out = Buffer.allocUnsafe(w * h * 3);
  const edgeThreshold = 14 + s * 28;
  const chromaBlend = Math.min(0.92, 0.45 + s * 0.5);

  for (let i = 0; i < orig.length; i += 3) {
    const r0 = orig[i], g0 = orig[i + 1], b0 = orig[i + 2];
    const r1 = lumaSmooth[i], g1 = lumaSmooth[i + 1], b1 = lumaSmooth[i + 2];
    const r2 = chromaSmooth[i], g2 = chromaSmooth[i + 1], b2 = chromaSmooth[i + 2];

    // YCbCr 変換で輝度と色差を分離
    const y0 = 0.299 * r0 + 0.587 * g0 + 0.114 * b0;
    const y1 = 0.299 * r1 + 0.587 * g1 + 0.114 * b1;

    const diffY = Math.abs(y0 - y1);
    // エッジが強いほど元輝度を維持し、平坦部ほど滑らかにする
    const lumaWeight = Math.max(0, 1 - diffY / edgeThreshold) * (0.35 + s * 0.6);
    const yFinal = y0 + (y1 - y0) * lumaWeight;

    const cb0 = -0.168736 * r0 - 0.331264 * g0 + 0.5 * b0;
    const cr0 = 0.5 * r0 - 0.418688 * g0 - 0.081312 * b0;
    const cb2 = -0.168736 * r2 - 0.331264 * g2 + 0.5 * b2;
    const cr2 = 0.5 * r2 - 0.418688 * g2 - 0.081312 * b2;

    const cbFinal = cb0 + (cb2 - cb0) * chromaBlend;
    const crFinal = cr0 + (cr2 - cr0) * chromaBlend;

    const rf = yFinal + 1.402 * crFinal;
    const gf = yFinal - 0.344136 * cbFinal - 0.714136 * crFinal;
    const bf = yFinal + 1.772 * cbFinal;

    out[i] = Math.max(0, Math.min(255, Math.round(rf)));
    out[i + 1] = Math.max(0, Math.min(255, Math.round(gf)));
    out[i + 2] = Math.max(0, Math.min(255, Math.round(bf)));
  }

  const outputPath = getTempOutPath('denoise');
  await sharp(out, { raw: { width: w, height: h, channels: 3 } })
    .sharpen({ sigma: 0.7, m1: 0.4, m2: 0.9 })
    .png({ compressionLevel: 6 })
    .toFile(outputPath);

  onProgress?.({ percent: 100, stage: 'ノイズ除去が完了しました' });
  return { outputPath, width: w, height: h };
}

/**
 * 2. キズ・折り目・ホコリ修復（マスク領域の周囲拡散インペインティング）
 */
export async function runInpaint(
  imageDataBase64: string,
  maskDataBase64: string,
  onProgress?: (p: { percent: number; stage: string }) => void
): Promise<{ outputPath: string; width: number; height: number }> {
  onProgress?.({ percent: 15, stage: '修復マスクを解析中...' });

  const imgBuf = base64ToBuffer(imageDataBase64);
  const maskBuf = base64ToBuffer(maskDataBase64);

  const { data: imgRaw, info } = await sharp(imgBuf)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;

  const maskRaw = await sharp(maskBuf)
    .resize(w, h, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer();

  // マスク配列（1 = 修復対象, 0 = 正常画素）
  const mask = new Uint8Array(w * h);
  let maskedCount = 0;
  for (let p = 0; p < w * h; p++) {
    const r = maskRaw[p * 4];
    const a = maskRaw[p * 4 + 3];
    if (a > 40 && r > 60) {
      mask[p] = 1;
      maskedCount++;
    }
  }

  if (maskedCount === 0) {
    const outputPath = getTempOutPath('inpaint');
    await sharp(imgRaw, { raw: { width: w, height: h, channels: 3 } }).png().toFile(outputPath);
    onProgress?.({ percent: 100, stage: '修復完了' });
    return { outputPath, width: w, height: h };
  }

  onProgress?.({ percent: 45, stage: 'キズ・折り目を周囲の質感で補完中...' });

  // 作業用 Float32 RGB と既知フラグ（known: 1=有効, 0=未埋）
  const work = new Float32Array(w * h * 3);
  const known = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) {
    if (mask[p] === 0) {
      known[p] = 1;
      work[p * 3] = imgRaw[p * 3];
      work[p * 3 + 1] = imgRaw[p * 3 + 1];
      work[p * 3 + 2] = imgRaw[p * 3 + 2];
    }
  }

  // 外周から内側へ向かって反復補完（最大120パス）
  const dx = [-1, 1, 0, 0, -1, 1, -1, 1];
  const dy = [0, 0, -1, 1, -1, -1, 1, 1];
  const dw = [1.0, 1.0, 1.0, 1.0, 0.7, 0.7, 0.7, 0.7];

  let remaining = maskedCount;
  for (let iter = 0; iter < 140 && remaining > 0; iter++) {
    const newlyFilled: number[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        if (known[p] === 1) continue;
        let sr = 0, sg = 0, sb = 0, sw = 0;
        for (let k = 0; k < 8; k++) {
          const nx = x + dx[k];
          const ny = y + dy[k];
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const np = ny * w + nx;
          if (known[np] === 1) {
            const wt = dw[k];
            sr += work[np * 3] * wt;
            sg += work[np * 3 + 1] * wt;
            sb += work[np * 3 + 2] * wt;
            sw += wt;
          }
        }
        if (sw > 0) {
          work[p * 3] = sr / sw;
          work[p * 3 + 1] = sg / sw;
          work[p * 3 + 2] = sb / sw;
          newlyFilled.push(p);
        }
      }
    }
    if (newlyFilled.length === 0) break;
    for (const p of newlyFilled) known[p] = 1;
    remaining -= newlyFilled.length;
  }

  onProgress?.({ percent: 80, stage: '境界を滑らかに馴染ませ中...' });

  // マスク内部のみ数回スムージングして継ぎ目を消す
  const next = new Float32Array(work.length);
  next.set(work);
  for (let pass = 0; pass < 6; pass++) {
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        if (mask[p] === 0) continue;
        const pL = p - 1, pR = p + 1, pU = p - w, pD = p + w;
        for (let c = 0; c < 3; c++) {
          next[p * 3 + c] =
            (work[p * 3 + c] * 2 +
              work[pL * 3 + c] +
              work[pR * 3 + c] +
              work[pU * 3 + c] +
              work[pD * 3 + c]) / 6;
        }
      }
    }
    work.set(next);
  }

  const out = Buffer.allocUnsafe(w * h * 3);
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.max(0, Math.min(255, Math.round(work[i])));
  }

  const outputPath = getTempOutPath('inpaint');
  await sharp(out, { raw: { width: w, height: h, channels: 3 } })
    .png({ compressionLevel: 6 })
    .toFile(outputPath);

  onProgress?.({ percent: 100, stage: 'キズ・折り目の修復が完了しました' });
  return { outputPath, width: w, height: h };
}

/**
 * 3. 白いフチの自動トリミング（スキャン余白の自動検出＆安全クロップ）
 */
export async function runAutoTrimBorder(
  imageDataBase64: string,
  onProgress?: (p: { percent: number; stage: string }) => void
): Promise<{ outputPath: string; width: number; height: number; trimmed: boolean }> {
  onProgress?.({ percent: 25, stage: 'スキャン余白（白いフチ）を検出中...' });

  const inputBuf = base64ToBuffer(imageDataBase64);
  const { data, info } = await sharp(inputBuf)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;

  const isBorderPixel = (x: number, y: number) => {
    const idx = (y * w + x) * 3;
    const r = data[idx], g = data[idx + 1], b = data[idx + 2];
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    // 白〜クリーム色の紙フチ、または極端な黒スキャンフチ
    return (luma >= 218 && spread <= 32) || luma <= 10;
  };

  const rowIsBorder = (y: number) => {
    let borderCnt = 0;
    const step = Math.max(1, Math.floor(w / 120));
    let total = 0;
    for (let x = 0; x < w; x += step) {
      if (isBorderPixel(x, y)) borderCnt++;
      total++;
    }
    return borderCnt / total >= 0.88;
  };

  const colIsBorder = (x: number) => {
    let borderCnt = 0;
    const step = Math.max(1, Math.floor(h / 120));
    let total = 0;
    for (let y = 0; y < h; y += step) {
      if (isBorderPixel(x, y)) borderCnt++;
      total++;
    }
    return borderCnt / total >= 0.88;
  };

  const maxCropX = Math.floor(w * 0.22);
  const maxCropY = Math.floor(h * 0.22);

  let top = 0;
  while (top < maxCropY && rowIsBorder(top)) top++;
  let bottom = h - 1;
  while (bottom > h - 1 - maxCropY && rowIsBorder(bottom)) bottom--;
  let left = 0;
  while (left < maxCropX && colIsBorder(left)) left++;
  let right = w - 1;
  while (right > w - 1 - maxCropX && colIsBorder(right)) right--;

  // 安全マージン（2px内側）
  if (top > 2) top = Math.min(top + 2, maxCropY);
  if (bottom < h - 3) bottom = Math.max(bottom - 2, h - 1 - maxCropY);
  if (left > 2) left = Math.min(left + 2, maxCropX);
  if (right < w - 3) right = Math.max(right - 2, w - 1 - maxCropX);

  const cropW = Math.max(64, right - left + 1);
  const cropH = Math.max(64, bottom - top + 1);
  const trimmed = left > 0 || top > 0 || cropW < w || cropH < h;

  onProgress?.({ percent: 75, stage: '余白をトリミングして書き出し中...' });
  const outputPath = getTempOutPath('trim');
  await sharp(inputBuf)
    .extract({ left, top, width: cropW, height: cropH })
    .png({ compressionLevel: 6 })
    .toFile(outputPath);

  onProgress?.({ percent: 100, stage: trimmed ? '白いフチを自動トリミングしました' : '余白は検出されませんでした' });
  return { outputPath, width: cropW, height: cropH, trimmed };
}

/**
 * 4. 傾き微調整（-15°〜+15° 回転＋黒欠け防止の自動内接クロップ）
 */
export async function runStraighten(
  imageDataBase64: string,
  angleDeg: number,
  onProgress?: (p: { percent: number; stage: string }) => void
): Promise<{ outputPath: string; width: number; height: number }> {
  onProgress?.({ percent: 30, stage: `傾き（${angleDeg.toFixed(1)}°）を補正中...` });
  const inputBuf = base64ToBuffer(imageDataBase64);
  const meta = await sharp(inputBuf).metadata();
  const w = meta.width || 1000;
  const h = meta.height || 1000;

  const rad = Math.abs(angleDeg) * (Math.PI / 180);
  const rotatedBuf = await sharp(inputBuf)
    .rotate(angleDeg, { background: { r: 0, g: 0, b: 0, alpha: 1 } })
    .png()
    .toBuffer();

  const rotMeta = await sharp(rotatedBuf).metadata();
  const rw = rotMeta.width || w;
  const rh = rotMeta.height || h;

  // 四隅の黒三角を確実にカットする内接矩形サイズを計算
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const scaleFactor = Math.max(
    (w * cosA + h * sinA) / w,
    (w * sinA + h * cosA) / h
  );
  const cropW = Math.max(64, Math.min(rw, Math.floor(w / scaleFactor)));
  const cropH = Math.max(64, Math.min(rh, Math.floor(h / scaleFactor)));
  const left = Math.max(0, Math.floor((rw - cropW) / 2));
  const top = Math.max(0, Math.floor((rh - cropH) / 2));

  const outputPath = getTempOutPath('straighten');
  await sharp(rotatedBuf)
    .extract({ left, top, width: cropW, height: cropH })
    .png({ compressionLevel: 6 })
    .toFile(outputPath);

  onProgress?.({ percent: 100, stage: '傾き補正が完了しました' });
  return { outputPath, width: cropW, height: cropH };
}
