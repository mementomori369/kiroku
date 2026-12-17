import { app, dialog, BrowserWindow } from 'electron';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

function base64ToBuffer(dataUrl: string): Buffer {
  const clean = dataUrl.replace(/^data:[^;]+;base64,/, '');
  return Buffer.from(clean, 'base64');
}

/**
 * モード1専用：ローカル擬似奥行きマップ（Depth Map）生成
 * 1) エッジ鮮鋭度（ピントが合っている前景・人物ほど高い）
 * 2) 中央人物・被写体の空間プライヤ
 * 3) 下方向ほど手前・上方向ほど奥（空・背景）になる遠近プライヤ
 * これらを sharp でローカル高速解析し、立体変形時に破綻しない滑らかなグレースケール深度マップを生成する。
 */
export async function generateLocalDepthMap(
  imageDataBase64: string
): Promise<{ depthMapBase64: string; width: number; height: number }> {
  const inputBuf = base64ToBuffer(imageDataBase64);
  const meta = await sharp(inputBuf).metadata();
  const origW = meta.width || 1000;
  const origH = meta.height || 1000;

  const dw = 240;
  const dh = Math.max(96, Math.round((origH / origW) * dw));

  const gray = await sharp(inputBuf)
    .resize(dw, dh, { fit: 'fill' })
    .grayscale()
    .raw()
    .toBuffer();

  const rawDepth = new Float32Array(dw * dh);

  for (let y = 0; y < dh; y++) {
    const ny = y / Math.max(1, dh - 1); // 0(上/背景・空) -> 1(下/手前)
    for (let x = 0; x < dw; x++) {
      const nx = x / Math.max(1, dw - 1);
      const idx = y * dw + x;

      // ピントの鋭さ（周囲画素との勾配量）
      const c = gray[idx];
      const l = x > 0 ? gray[idx - 1] : c;
      const r = x < dw - 1 ? gray[idx + 1] : c;
      const u = y > 0 ? gray[idx - dw] : c;
      const d = y < dh - 1 ? gray[idx + dw] : c;
      const edge = Math.min(1, (Math.abs(r - l) + Math.abs(d - u)) / 170);

      // 中央〜やや下の主被写体（人物や中心対象）を手前に浮かせる重み
      const dx = (nx - 0.5) * 1.75;
      const dy = (ny - 0.55) * 1.6;
      const centerWeight = Math.exp(-(dx * dx + dy * dy));

      // 下方向を手前、上端を奥とする遠近プライヤ
      const verticalPrior = Math.pow(ny, 1.12);

      rawDepth[idx] = edge * 0.38 + centerWeight * 0.35 + verticalPrior * 0.27;
    }
  }

  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < rawDepth.length; i++) {
    if (rawDepth[i] < minV) minV = rawDepth[i];
    if (rawDepth[i] > maxV) maxV = rawDepth[i];
  }
  const span = Math.max(0.0001, maxV - minV);
  const depthBuf = Buffer.allocUnsafe(dw * dh);
  for (let i = 0; i < rawDepth.length; i++) {
    depthBuf[i] = Math.max(0, Math.min(255, Math.round(((rawDepth[i] - minV) / span) * 255)));
  }

  // 境界のちぎれを防ぐため滑らかにガウシアン平滑化
  const smoothPng = await sharp(depthBuf, { raw: { width: dw, height: dh, channels: 1 } })
    .blur(7.5)
    .normalize()
    .png()
    .toBuffer();

  return {
    depthMapBase64: `data:image/png;base64,${smoothPng.toString('base64')}`,
    width: dw,
    height: dh,
  };
}

/**
 * 生成した2.5D AI立体動画（MP4 / WebM）をローカル保存
 */
export async function saveVideoFile(
  win: BrowserWindow | null,
  payload: {
    videoBase64: string;
    ext: string;
    baseName: string;
    sourcePath?: string | null;
    askDialog?: boolean;
  }
): Promise<{ saved: boolean; filePath?: string }> {
  const buf = base64ToBuffer(payload.videoBase64);
  const cleanBase = (payload.baseName || 'kiroku_photo').replace(/\.[^.]+$/, '');
  const ext = (payload.ext || 'webm').replace(/^\./, '');
  const defaultName = `${cleanBase}_kiroku_25d.${ext}`;

  if (!payload.askDialog && payload.sourcePath) {
    const dir = path.dirname(payload.sourcePath);
    if (fs.existsSync(dir)) {
      let outPath = path.join(dir, defaultName);
      let n = 2;
      while (fs.existsSync(outPath)) {
        outPath = path.join(dir, `${cleanBase}_kiroku_25d_${n}.${ext}`);
        n++;
      }
      fs.writeFileSync(outPath, buf);
      return { saved: true, filePath: outPath };
    }
  }

  if (!win) return { saved: false };
  const res = await dialog.showSaveDialog(win, {
    title: '2.5D AI立体動画を保存',
    defaultPath: path.join(app.getPath('desktop'), defaultName),
    filters: [{ name: '動画ファイル', extensions: [ext, 'mp4', 'webm'] }],
  });
  if (res.canceled || !res.filePath) return { saved: false };
  fs.writeFileSync(res.filePath, buf);
  return { saved: true, filePath: res.filePath };
}
