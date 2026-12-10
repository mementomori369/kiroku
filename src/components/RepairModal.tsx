import React, { useEffect, useRef, useState } from 'react';
import { Eraser, RotateCcw, Sparkles, X } from 'lucide-react';

interface RepairModalProps {
  imageUrl: string;
  lang: 'ja' | 'en';
  isProcessing: boolean;
  onClose: () => void;
  onApply: (maskDataBase64: string) => Promise<void>;
}

export const RepairModal: React.FC<RepairModalProps> = ({
  imageUrl,
  lang,
  isProcessing,
  onClose,
  onApply,
}) => {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [brushSize, setBrushSize] = useState(26);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasStrokes, setHasStrokes] = useState(false);
  const lastPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const img = imgRef.current;
    const canvas = maskCanvasRef.current;
    if (!img || !canvas) return;
    const syncSize = () => {
      canvas.width = img.naturalWidth || 1000;
      canvas.height = img.naturalHeight || 1000;
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
      setHasStrokes(false);
    };
    if (img.complete && img.naturalWidth > 0) syncSize();
    else img.onload = syncSize;
  }, [imageUrl]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = maskCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
      scaleFactor: (scaleX + scaleY) * 0.5,
    };
  };

  const drawSegment = (
    from: { x: number; y: number },
    to: { x: number; y: number },
    scaleFactor: number
  ) => {
    const canvas = maskCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = 'rgba(255, 68, 92, 0.85)';
    ctx.fillStyle = 'rgba(255, 68, 92, 0.85)';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(4, brushSize * scaleFactor);

    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    setHasStrokes(true);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getCanvasPoint(e);
    setIsDrawing(true);
    lastPosRef.current = { x: pt.x, y: pt.y };
    drawSegment(pt, pt, pt.scaleFactor);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing || !lastPosRef.current) return;
    const pt = getCanvasPoint(e);
    drawSegment(lastPosRef.current, pt, pt.scaleFactor);
    lastPosRef.current = { x: pt.x, y: pt.y };
  };

  const handlePointerUp = () => {
    setIsDrawing(false);
    lastPosRef.current = null;
  };

  const handleClear = () => {
    const canvas = maskCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    setHasStrokes(false);
  };

  const handleRun = async () => {
    const canvas = maskCanvasRef.current;
    if (!canvas || !hasStrokes) return;
    const maskDataUrl = canvas.toDataURL('image/png');
    await onApply(maskDataUrl);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-6">
      <div className="flex h-full max-h-[88vh] w-full max-w-[960px] flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#121319] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Eraser className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <div>
              <h3 className="text-sm font-semibold text-white">
                {lang === 'ja' ? 'キズ・折り目・ホコリ修復ブラシ' : 'Scratch & Dust Repair Brush'}
              </h3>
              <p className="text-[11px] text-zinc-400">
                {lang === 'ja'
                  ? '消したいキズや折り目を赤く塗りつぶして「修復を実行」を押してください'
                  : 'Paint over scratches or folds in red, then click Apply Repair'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-[#0a0b0f] p-4 select-none">
          <div className="relative inline-flex max-h-full max-w-full items-center justify-center">
            <img
              ref={imgRef}
              src={imageUrl}
              alt="repair-target"
              draggable={false}
              className="max-h-[66vh] max-w-full rounded-lg object-contain pointer-events-none"
            />
            <canvas
              ref={maskCanvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-black/30 px-5 py-3">
          <div className="flex items-center gap-3">
            <span className="text-xs text-zinc-300">
              {lang === 'ja' ? 'ブラシ太さ' : 'Brush Size'}: {brushSize}px
            </span>
            <input
              type="range"
              min={6}
              max={80}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
              className="w-36"
            />
            <button
              type="button"
              onClick={handleClear}
              disabled={!hasStrokes || isProcessing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{lang === 'ja' ? '塗りをクリア' : 'Clear'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isProcessing}
              className="rounded-xl border border-white/12 bg-white/5 px-4 py-2 text-xs text-zinc-300 hover:bg-white/10 cursor-pointer"
            >
              {lang === 'ja' ? 'キャンセル' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={handleRun}
              disabled={!hasStrokes || isProcessing}
              className="kiroku-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold disabled:opacity-40 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>
                {isProcessing
                  ? (lang === 'ja' ? '修復中...' : 'Repairing...')
                  : (lang === 'ja' ? '修復を実行' : 'Apply Repair')}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
