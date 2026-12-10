import { Adjustments, CropRect } from '../types';

export async function urlToBlobUrl(url: string): Promise<string> {
  const res = await fetch(url);
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

export function buildCssFilter(adj: Adjustments): string {
  const warmSepia = adj.warmth > 0 ? adj.warmth * 0.6 : 0;
  const coolHue = adj.warmth < 0 ? adj.warmth * 0.5 : 0;
  return [
    `brightness(${adj.brightness}%)`,
    `contrast(${adj.contrast}%)`,
    `saturate(${adj.saturation}%)`,
    warmSepia > 0 ? `sepia(${warmSepia}%)` : '',
    coolHue !== 0 ? `hue-rotate(${coolHue}deg)` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

export async function renderCroppedRotatedBase64(
  srcUrl: string,
  rotation: 0 | 90 | 180 | 270,
  crop: CropRect | null
): Promise<string> {
  const img = await loadImage(srcUrl);
  const isRotated90 = rotation === 90 || rotation === 270;
  const rotW = isRotated90 ? img.naturalHeight : img.naturalWidth;
  const rotH = isRotated90 ? img.naturalWidth : img.naturalHeight;

  const rotCanvas = document.createElement('canvas');
  rotCanvas.width = rotW;
  rotCanvas.height = rotH;
  const rctx = rotCanvas.getContext('2d')!;
  rctx.translate(rotW / 2, rotH / 2);
  rctx.rotate((rotation * Math.PI) / 180);
  rctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);

  if (!crop) {
    return rotCanvas.toDataURL('image/png');
  }

  const sx = Math.max(0, Math.round(crop.x * rotW));
  const sy = Math.max(0, Math.round(crop.y * rotH));
  const sw = Math.max(1, Math.round(crop.w * rotW));
  const sh = Math.max(1, Math.round(crop.h * rotH));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = sw;
  outCanvas.height = sh;
  const octx = outCanvas.getContext('2d')!;
  octx.drawImage(rotCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  return outCanvas.toDataURL('image/png');
}

export async function composeFinalBase64(params: {
  originalUrl: string;
  restoredUrl: string | null;
  rotation: 0 | 90 | 180 | 270;
  crop: CropRect | null;
  adjustments: Adjustments;
}): Promise<string> {
  const { originalUrl, restoredUrl, rotation, crop, adjustments } = params;

  const baseOriginalDataUrl = await renderCroppedRotatedBase64(
    originalUrl,
    rotation,
    crop
  );
  const origImg = await loadImage(baseOriginalDataUrl);

  let targetW = origImg.naturalWidth;
  let targetH = origImg.naturalHeight;
  let restImg: HTMLImageElement | null = null;

  if (restoredUrl) {
    restImg = await loadImage(restoredUrl);
    targetW = restImg.naturalWidth;
    targetH = restImg.naturalHeight;
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d')!;

  ctx.filter = buildCssFilter(adjustments);

  if (restImg) {
    // Draw original scaled to target, then overlay restored with blend alpha
    ctx.globalAlpha = 1;
    ctx.drawImage(origImg, 0, 0, targetW, targetH);
    ctx.globalAlpha = Math.max(0, Math.min(1, adjustments.blend / 100));
    ctx.drawImage(restImg, 0, 0, targetW, targetH);
    ctx.globalAlpha = 1;
  } else {
    ctx.drawImage(origImg, 0, 0, targetW, targetH);
  }

  ctx.filter = 'none';

  // Subtle monochrome film grain if enabled
  if (adjustments.grain > 0) {
    const grainCanvas = document.createElement('canvas');
    const gSize = 256;
    grainCanvas.width = gSize;
    grainCanvas.height = gSize;
    const gCtx = grainCanvas.getContext('2d')!;
    const imgData = gCtx.createImageData(gSize, gSize);
    const data = imgData.data;
    const strength = Math.round((adjustments.grain / 40) * 42);
    for (let i = 0; i < data.length; i += 4) {
      const v = Math.random() > 0.5 ? 255 : 0;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = Math.round(Math.random() * strength);
    }
    gCtx.putImageData(imgData, 0, 0);
    const pattern = ctx.createPattern(grainCanvas, 'repeat');
    if (pattern) {
      ctx.globalCompositeOperation = 'overlay';
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  return canvas.toDataURL('image/png');
}

export function playCompletionChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [523.25, 659.25, 783.99]; // C5 - E5 - G5 soft chord
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.08);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.07, now + idx * 0.08 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.08 + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.7);
    });
  } catch {
    // Ignore audio errors on muted systems
  }
}


export async function analyzeAutoColorAdjustments(srcUrl: string): Promise<Partial<Adjustments>> {
  const img = await loadImage(srcUrl);
  const canvas = document.createElement("canvas");
  const size = 96;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);

  let sumR = 0, sumG = 0, sumB = 0, sumLum = 0;
  let minLum = 255, maxLum = 0;
  const count = size * size;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    sumR += r; sumG += g; sumB += b;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    sumLum += lum;
    if (lum < minLum) minLum = lum;
    if (lum > maxLum) maxLum = lum;
  }

  const avgR = sumR / count;
  const avgB = sumB / count;
  const avgLum = sumLum / count;
  const lumRange = Math.max(1, maxLum - minLum);

  const brightness = Math.round(Math.max(88, Math.min(118, 100 + (128 - avgLum) * 0.22)));
  const contrast = Math.round(Math.max(100, Math.min(126, 100 + (220 - lumRange) * 0.18)));
  const yellowCast = avgR - avgB;
  const warmth = Math.round(Math.max(-22, Math.min(14, -yellowCast * 0.25)));
  const saturation = 114;

  return { brightness, contrast, saturation, warmth };
}
