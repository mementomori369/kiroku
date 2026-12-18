import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Eye,
  Film,
  FolderOpen,
  Play,
  Save,
  Square,
  X,
} from 'lucide-react';

export interface VideoModalProps {
  imageDataBase64: string;
  baseName: string;
  sourcePath?: string | null;
  lang?: 'ja' | 'en';
  onClose?: () => void;
  onSavedToast?: (msg: string, savedPath?: string) => void;
}

type MotionPreset = 'dollyIn' | 'orbit3d' | 'breathe' | 'panSlow' | 'dollyOut';

const NO_DRAG_STYLE = { WebkitAppRegion: 'no-drag' } as React.CSSProperties;

const MOTION_PRESETS: { id: MotionPreset; labelJa: string; labelEn: string; descJa: string }[] = [
  { id: 'dollyIn', labelJa: 'ゆっくり寄り', labelEn: 'Dolly In', descJa: '被写体へ映画のように静かに寄る' },
  { id: 'orbit3d', labelJa: '立体スイング', labelEn: '3D Orbit', descJa: '手前と背景の奥行き差を際立たせる' },
  { id: 'breathe', labelJa: '人物の呼吸', labelEn: 'Portrait Breathe', descJa: '肖像・家族写真に自然な生命感を宿す' },
  { id: 'panSlow', labelJa: 'パノラマ流し', labelEn: 'Slow Pan', descJa: '風景や集合写真を滑らかに横移動' },
  { id: 'dollyOut', labelJa: 'ドラマチック引き', labelEn: 'Dolly Out', descJa: '余韻を残しながらゆっくり遠ざかる' },
];

export const VideoModal: React.FC<VideoModalProps> = ({
  imageDataBase64,
  baseName,
  sourcePath,
  lang = 'ja',
  onClose,
  onSavedToast,
}) => {
  const [closedLocally, setClosedLocally] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const depthPixelsRef = useRef<{ data: Uint8ClampedArray; w: number; h: number } | null>(null);
  const srcPixelsRef = useRef<{ data: Uint8ClampedArray; w: number; h: number } | null>(null);
  const rafRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [preparingDepth, setPreparingDepth] = useState(true);
  const [depthPreviewUrl, setDepthPreviewUrl] = useState<string | null>(null);
  const [showDepthMap, setShowDepthMap] = useState<boolean>(false);

  const [motion, setMotion] = useState<MotionPreset>('orbit3d');
  const [durationSec, setDurationSec] = useState<number>(5);
  const [intensity, setIntensity] = useState<number>(65);
  const [lightMotes, setLightMotes] = useState<boolean>(true);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordPercent, setRecordPercent] = useState<number>(0);
  const [savedVideoPath, setSavedVideoPath] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const handleClose = useCallback((e?: React.SyntheticEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    setClosedLocally(true);
    if (typeof onCloseRef.current === 'function') {
      try {
        onCloseRef.current();
      } catch {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !isRecording) {
        ev.preventDefault();
        ev.stopPropagation();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [handleClose, isRecording]);

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      setPreparingDepth(true);
      setExportError(null);
      try {
        const img = new Image();
        await new Promise<void>((res, rej) => {
          img.onload = () => res();
          img.onerror = () => rej(new Error('画像の読み込みに失敗しました'));
          img.src = imageDataBase64;
        });
        if (cancelled) return;

        const maxSide = 960;
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const cw = Math.max(320, Math.round((img.naturalWidth * scale) / 2) * 2);
        const ch = Math.max(240, Math.round((img.naturalHeight * scale) / 2) * 2);

        const off = document.createElement('canvas');
        off.width = cw;
        off.height = ch;
        const octx = off.getContext('2d')!;
        octx.drawImage(img, 0, 0, cw, ch);
        srcPixelsRef.current = {
          data: octx.getImageData(0, 0, cw, ch).data,
          w: cw,
          h: ch,
        };

        if (canvasRef.current) {
          canvasRef.current.width = cw;
          canvasRef.current.height = ch;
        }

        const depthRes = await window.kirokuAPI.generateLocalDepthMap(imageDataBase64);
        if (cancelled) return;
        setDepthPreviewUrl(depthRes.depthMapBase64);

        const dImg = new Image();
        await new Promise<void>((res, rej) => {
          dImg.onload = () => res();
          dImg.onerror = () => rej(new Error('奥行きマップの読み込みに失敗しました'));
          dImg.src = depthRes.depthMapBase64;
        });
        const dOff = document.createElement('canvas');
        dOff.width = cw;
        dOff.height = ch;
        const dCtx = dOff.getContext('2d')!;
        dCtx.drawImage(dImg, 0, 0, cw, ch);
        depthPixelsRef.current = {
          data: dCtx.getImageData(0, 0, cw, ch).data,
          w: cw,
          h: ch,
        };
      } catch (err) {
        if (!cancelled) {
          setExportError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!cancelled) setPreparingDepth(false);
      }
    };
    init();

    return () => {
      cancelled = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [imageDataBase64]);

  const renderFrame = (tNorm: number) => {
    const canvas = canvasRef.current;
    const srcObj = srcPixelsRef.current;
    const depthObj = depthPixelsRef.current;
    if (!canvas || !srcObj || !depthObj) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { w, h, data: src } = srcObj;
    const depth = depthObj.data;
    const power = intensity / 100;

    const smoothT = 0.5 - 0.5 * Math.cos(Math.PI * tNorm);
    const waveX = Math.sin(Math.PI * 2 * tNorm);
    const waveY = Math.cos(Math.PI * 2 * tNorm) - 1;

    let shiftX = 0;
    let shiftY = 0;
    let zoom = 1.04;

    if (motion === 'dollyIn') {
      zoom = 1.03 + smoothT * (0.12 * power);
      shiftX = Math.sin(Math.PI * tNorm) * 10 * power;
      shiftY = -smoothT * 8 * power;
    } else if (motion === 'dollyOut') {
      zoom = 1.03 + (1 - smoothT) * (0.12 * power);
      shiftX = -Math.sin(Math.PI * tNorm) * 10 * power;
      shiftY = (1 - smoothT) * 6 * power;
    } else if (motion === 'orbit3d') {
      zoom = 1.06 + 0.03 * power;
      shiftX = waveX * 26 * power;
      shiftY = Math.sin(Math.PI * 2 * tNorm) * 6 * power;
    } else if (motion === 'breathe') {
      zoom = 1.03 + Math.sin(Math.PI * 2 * tNorm) * 0.036 * power;
      shiftX = Math.sin(Math.PI * 2 * tNorm) * 7 * power;
      shiftY = waveY * 7 * power;
    } else if (motion === 'panSlow') {
      zoom = 1.08 + 0.02 * power;
      shiftX = (smoothT - 0.5) * 38 * power;
      shiftY = Math.sin(Math.PI * tNorm) * 5 * power;
    }

    const outImg = ctx.createImageData(w, h);
    const dst = outImg.data;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const invZoom = 1 / zoom;
    const maxParallax = Math.min(w, h) * 0.044 * power;

    for (let y = 0; y < h; y++) {
      const baseY = (y - cy) * invZoom + cy;
      const rowOff = y * w;
      for (let x = 0; x < w; x++) {
        const baseX = (x - cx) * invZoom + cx;
        const bx = baseX < 0 ? 0 : baseX >= w - 1 ? w - 1 : baseX | 0;
        const by = baseY < 0 ? 0 : baseY >= h - 1 ? h - 1 : baseY | 0;
        const dVal = depth[(by * w + bx) * 4] / 255 - 0.5;

        let sx = baseX - shiftX * (0.45 + dVal * 1.45) - dVal * (shiftX * 0.06) * (maxParallax / 20);
        let sy = baseY - shiftY * (0.45 + dVal * 1.45);

        if (sx < 0) sx = 0;
        else if (sx >= w - 1) sx = w - 1.001;
        if (sy < 0) sy = 0;
        else if (sy >= h - 1) sy = h - 1.001;

        const x0 = sx | 0;
        const y0 = sy | 0;
        const fx = sx - x0;
        const fy = sy - y0;

        const p00 = (y0 * w + x0) * 4;
        const p10 = p00 + 4;
        const p01 = p00 + w * 4;
        const p11 = p01 + 4;

        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;

        const outIdx = (rowOff + x) * 4;
        dst[outIdx] = src[p00] * w00 + src[p10] * w10 + src[p01] * w01 + src[p11] * w11;
        dst[outIdx + 1] = src[p00 + 1] * w00 + src[p10 + 1] * w10 + src[p01 + 1] * w01 + src[p11 + 1] * w11;
        dst[outIdx + 2] = src[p00 + 2] * w00 + src[p10 + 2] * w10 + src[p01 + 2] * w01 + src[p11 + 2] * w11;
        dst[outIdx + 3] = 255;
      }
    }

    ctx.putImageData(outImg, 0, 0);

    if (lightMotes) {
      ctx.save();
      for (let i = 0; i < 18; i++) {
        const seed = i * 137.5;
        const px = ((Math.sin(seed) * 0.5 + 0.5) * w + tNorm * (18 + (i % 5) * 8)) % w;
        const py = ((Math.cos(seed * 1.3) * 0.5 + 0.5) * h - tNorm * (14 + (i % 4) * 6) + h) % h;
        const radius = 1.6 + (i % 4) * 1.15;
        const alpha = (0.11 + 0.16 * Math.sin(tNorm * Math.PI * 2 + i)) * power;
        const g = ctx.createRadialGradient(px, py, 0, px, py, radius * 4);
        g.addColorStop(0, `rgba(255, 244, 214, ${Math.max(0.02, alpha)})`);
        g.addColorStop(1, 'rgba(255, 244, 214, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, radius * 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  };

  useEffect(() => {
    if (preparingDepth || !isPlaying || isRecording || showDepthMap || closedLocally) return;
    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = (now - start) / 1000;
      const tNorm = (elapsed % durationSec) / durationSec;
      renderFrame(tNorm);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [preparingDepth, isPlaying, isRecording, showDepthMap, closedLocally, motion, durationSec, intensity, lightMotes]);

  const handleExportVideo = async (askDialog: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas || isRecording || preparingDepth) return;
    setShowDepthMap(false);
    setIsRecording(true);
    setRecordPercent(0);
    setSavedVideoPath(null);
    setExportError(null);

    try {
      const candidates = [
        { mime: 'video/mp4;codecs=avc1', ext: 'mp4' },
        { mime: 'video/mp4', ext: 'mp4' },
        { mime: 'video/webm;codecs=vp9', ext: 'webm' },
        { mime: 'video/webm;codecs=vp8', ext: 'webm' },
        { mime: 'video/webm', ext: 'webm' },
      ];
      const picked = candidates.find((c) => MediaRecorder.isTypeSupported(c.mime)) || candidates[4];
      const stream = canvas.captureStream(30);
      const recorder = new MediaRecorder(stream, {
        mimeType: picked.mime,
        videoBitsPerSecond: 6_500_000,
      });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: picked.mime }));
      });

      recorder.start();
      const totalMs = durationSec * 1000;
      const startTime = performance.now();

      await new Promise<void>((resolve) => {
        const step = (now: number) => {
          const elapsed = now - startTime;
          const tNorm = Math.min(1, elapsed / totalMs);
          renderFrame(tNorm);
          setRecordPercent(Math.min(99, Math.round(tNorm * 100)));
          if (elapsed < totalMs) {
            requestAnimationFrame(step);
          } else {
            resolve();
          }
        };
        requestAnimationFrame(step);
      });

      recorder.stop();
      const blob = await donePromise;
      setRecordPercent(100);

      const dataUrl = await new Promise<string>((resolve) => {
        const fr = new FileReader();
        fr.onloadend = () => resolve(String(fr.result || ''));
        fr.readAsDataURL(blob);
      });

      const saved = await window.kirokuAPI.saveVideoFile({
        videoBase64: dataUrl,
        ext: picked.ext,
        baseName,
        sourcePath,
        askDialog,
      });

      if (saved.saved && saved.filePath) {
        setSavedVideoPath(saved.filePath);
        if (typeof onSavedToast === 'function') {
          onSavedToast(
            lang === 'ja'
              ? `2.5D AI立体動画（.${picked.ext}）を保存しました！`
              : `2.5D AI video (.${picked.ext}) saved!`,
            saved.filePath
          );
        }
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsRecording(false);
    }
  };

  if (closedLocally) return null;

  const modalContent = (
    <div
      style={NO_DRAG_STYLE}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isRecording) handleClose(e);
      }}
      className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/80 backdrop-blur-md p-5"
    >
      <div
        style={NO_DRAG_STYLE}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full max-h-[90vh] w-full max-w-[1000px] flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#121319] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Film className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <div>
              <h3 className="text-sm font-semibold text-white">
                {lang === 'ja'
                  ? '内蔵 2.5D AI立体シネマティック動画（完全ローカル・無料）'
                  : 'Built-in 2.5D AI Cinematic Video (Local & Free)'}
              </h3>
              <p className="text-[11px] text-zinc-400">
                {lang === 'ja'
                  ? '追加設定ゼロで写真の奥行きをローカル解析し、手前の人物と背景を立体的に動かして動画保存します'
                  : 'Automatically analyzes depth locally to render 2.5D parallax cinematic motion'}
              </p>
            </div>
          </div>
          <button
            type="button"
            style={NO_DRAG_STYLE}
            onClick={handleClose}
            aria-label="閉じる"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/15 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-1 min-h-0 flex-col md:flex-row overflow-hidden">
          <div className="relative flex flex-1 flex-col items-center justify-center bg-[#090a0e] p-4 overflow-hidden">
            {preparingDepth && (
              <div className="text-xs text-zinc-300 animate-pulse">
                写真の奥行きマップ（Depth Map）をローカル解析中...
              </div>
            )}

            <canvas
              ref={canvasRef}
              className={`max-h-[68vh] max-w-full rounded-xl shadow-2xl border border-white/10 ${
                preparingDepth || showDepthMap ? 'hidden' : 'block'
              }`}
            />

            {!preparingDepth && showDepthMap && depthPreviewUrl && (
              <div className="flex flex-col items-center gap-2">
                <img
                  src={depthPreviewUrl}
                  alt="depth-map"
                  className="max-h-[64vh] max-w-full rounded-xl border border-white/15"
                />
                <span className="text-[11px] text-zinc-400">
                  白い部分ほど手前（大きく動く）、黒い部分ほど奥（背景）として処理されます
                </span>
              </div>
            )}

            {!preparingDepth && depthPreviewUrl && !isRecording && (
              <button
                type="button"
                style={NO_DRAG_STYLE}
                onClick={() => setShowDepthMap((v) => !v)}
                className="absolute bottom-4 left-4 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/65 px-2.5 py-1.5 text-[11px] text-zinc-200 hover:bg-black/85 cursor-pointer backdrop-blur-sm"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>{showDepthMap ? '立体動画プレビューへ戻る' : '奥行きマップを確認'}</span>
              </button>
            )}

            {isRecording && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/70 backdrop-blur-sm gap-3">
                <div className="text-sm font-bold text-white">
                  2.5D AI立体動画を書き出し中... {recordPercent}%
                </div>
                <div className="h-2.5 w-64 overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${recordPercent}%`, backgroundColor: 'var(--accent)' }}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="w-full md:w-[310px] shrink-0 border-t md:border-t-0 md:border-l border-white/10 bg-[#15161f] p-4 flex flex-col gap-4 overflow-y-auto">
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold text-zinc-300">
                カメラワーク（5種類）
              </span>
              <div className="flex flex-col gap-1.5">
                {MOTION_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    style={NO_DRAG_STYLE}
                    disabled={isRecording}
                    onClick={() => {
                      setShowDepthMap(false);
                      setMotion(p.id);
                    }}
                    className={`rounded-xl px-3 py-2 text-left transition-colors cursor-pointer ${
                      motion === p.id
                        ? 'kiroku-btn-primary'
                        : 'border border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-white/10'
                    }`}
                  >
                    <div className="text-xs font-bold">
                      {lang === 'ja' ? p.labelJa : p.labelEn}
                    </div>
                    <div
                      className={`text-[10px] mt-0.5 ${
                        motion === p.id ? 'opacity-85' : 'text-zinc-400'
                      }`}
                    >
                      {p.descJa}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[11px] text-zinc-300">
                <span>動画の長さ</span>
                <span className="font-mono text-zinc-400">{durationSec}秒</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {[3, 5, 8].map((s) => (
                  <button
                    key={s}
                    type="button"
                    style={NO_DRAG_STYLE}
                    disabled={isRecording}
                    onClick={() => setDurationSec(s)}
                    className={`rounded-lg py-1.5 text-xs font-semibold cursor-pointer ${
                      durationSec === s
                        ? 'kiroku-btn-primary'
                        : 'border border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    {s}秒
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[11px] text-zinc-300">
                <span>立体感・動きの強さ</span>
                <span className="font-mono text-zinc-400">{intensity}%</span>
              </div>
              <input
                type="range"
                min={20}
                max={100}
                disabled={isRecording}
                value={intensity}
                onChange={(e) => setIntensity(Number(e.target.value))}
                className="w-full"
              />
            </div>

            <label className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs text-zinc-200 cursor-pointer">
              <span>光の空気感（微粒子）</span>
              <input
                type="checkbox"
                disabled={isRecording}
                checked={lightMotes}
                onChange={(e) => setLightMotes(e.target.checked)}
              />
            </label>

            <button
              type="button"
              style={NO_DRAG_STYLE}
              onClick={() => {
                setShowDepthMap(false);
                setIsPlaying((v) => !v);
              }}
              disabled={preparingDepth || isRecording}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 py-2 text-xs text-zinc-200 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
            >
              {isPlaying ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span>{isPlaying ? 'プレビュー一時停止' : 'プレビュー再生'}</span>
            </button>

            <div className="flex flex-col gap-1.5 pt-1">
              <button
                type="button"
                style={NO_DRAG_STYLE}
                disabled={preparingDepth || isRecording}
                onClick={() => handleExportVideo(false)}
                className="kiroku-btn-primary inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold disabled:opacity-40 cursor-pointer"
              >
                <Save className="h-4 w-4" />
                <span>{isRecording ? '書き出し中...' : '動画ファイル保存（元フォルダへ）'}</span>
              </button>
              <button
                type="button"
                style={NO_DRAG_STYLE}
                disabled={preparingDepth || isRecording}
                onClick={() => handleExportVideo(true)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] py-2 text-[11px] text-zinc-300 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
              >
                <span>保存先を選んで書き出す...</span>
              </button>
            </div>

            {exportError && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
                {exportError}
              </div>
            )}

            {savedVideoPath && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-[11px] text-emerald-100 flex flex-col gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-white">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  <span>動画の保存が完了しました！</span>
                </div>
                <button
                  type="button"
                  style={NO_DRAG_STYLE}
                  onClick={() => window.kirokuAPI?.revealDownloadedUpdate?.(savedVideoPath)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/10 py-1.5 text-xs text-white hover:bg-white/20 cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>保存先フォルダを開く</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};

export default VideoModal;
