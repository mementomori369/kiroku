import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Upload, Sparkles, Loader2 } from 'lucide-react';
import { Adjustments, CropRatioId, CropRect, PhotoItem, RestoreProgress } from '../types';
import { buildCssFilter, renderCroppedRotatedBase64 } from '../utils/imageProcessor';

interface Props {
  photo: PhotoItem | null;
  compareMode: 'split' | 'after' | 'before';
  zoom: number;
  adjustments: Adjustments;
  cropActive: boolean;
  cropRatio: CropRatioId;
  draftCrop: CropRect;
  onChangeDraftCrop: (rect: CropRect) => void;
  isProcessing: boolean;
  restoreProgress: RestoreProgress | null;
  onCancelRestore: () => void;
  onDropFiles: (files: FileList) => void;
  onClickSelectFile: () => void;
}

const RATIO_VALUES: Record<CropRatioId, number | null> = {
  free: null,
  '1:1': 1,
  '4:3': 4 / 3,
  '16:9': 16 / 9,
  L: 127 / 89,
  '2L': 178 / 127,
  postcard: 148 / 100,
  A4: 297 / 210,
};

export const CompareCanvas: React.FC<Props> = ({
  photo,
  compareMode,
  zoom,
  adjustments,
  cropActive,
  cropRatio,
  draftCrop,
  onChangeDraftCrop,
  isProcessing,
  restoreProgress,
  onCancelRestore,
  onDropFiles,
  onClickSelectFile,
}) => {
  const { t } = useTranslation();
  const [splitPos, setSplitPos] = useState(50);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [preparedBeforeUrl, setPreparedBeforeUrl] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const cropDragRef = useRef<{
    type: 'move' | 'se';
    startX: number;
    startY: number;
    initial: CropRect;
  } | null>(null);

  useEffect(() => {
    let active = true;
    if (!photo) {
      setPreparedBeforeUrl(null);
      return;
    }
    const targetCrop = cropActive ? null : photo.crop;
    renderCroppedRotatedBase64(photo.originalUrl, photo.rotation, targetCrop)
      .then((url) => {
        if (active) setPreparedBeforeUrl(url);
      })
      .catch(() => {
        if (active) setPreparedBeforeUrl(photo.originalUrl);
      });
    return () => {
      active = false;
    };
  }, [photo?.id, photo?.originalUrl, photo?.rotation, photo?.crop, cropActive]);

  useEffect(() => {
    if (!cropActive || !photo) return;
    const ratio = RATIO_VALUES[cropRatio];
    if (!ratio) return;
    const isRot = photo.rotation === 90 || photo.rotation === 270;
    const imgW = isRot ? photo.height : photo.width;
    const imgH = isRot ? photo.width : photo.height;
    if (!imgW || !imgH) return;
    const imgRatio = imgW / imgH;

    let w = 0.82;
    let h = (w * imgRatio) / ratio;
    if (h > 0.82) {
      h = 0.82;
      w = (h * ratio) / imgRatio;
    }
    onChangeDraftCrop({
      x: (1 - w) / 2,
      y: (1 - h) / 2,
      w,
      h,
    });
  }, [cropRatio, cropActive]);

  useEffect(() => {
    if (!draggingSplit) return;
    const onMove = (e: MouseEvent) => {
      if (!stageRef.current) return;
      const rect = stageRef.current.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setSplitPos(Math.max(2, Math.min(98, pct)));
    };
    const onUp = () => setDraggingSplit(false);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [draggingSplit]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!cropDragRef.current || !stageRef.current) return;
      const rect = stageRef.current.getBoundingClientRect();
      const dx = (e.clientX - cropDragRef.current.startX) / rect.width;
      const dy = (e.clientY - cropDragRef.current.startY) / rect.height;
      const init = cropDragRef.current.initial;

      if (cropDragRef.current.type === 'move') {
        const nx = Math.max(0, Math.min(1 - init.w, init.x + dx));
        const ny = Math.max(0, Math.min(1 - init.h, init.y + dy));
        onChangeDraftCrop({ ...init, x: nx, y: ny });
      } else {
        let nw = Math.max(0.12, Math.min(1 - init.x, init.w + dx));
        let nh = Math.max(0.12, Math.min(1 - init.y, init.h + dy));
        const ratio = RATIO_VALUES[cropRatio];
        if (ratio && photo) {
          const isRot = photo.rotation === 90 || photo.rotation === 270;
          const imgW = isRot ? photo.height : photo.width;
          const imgH = isRot ? photo.width : photo.height;
          const imgRatio = imgW / imgH;
          nh = (nw * imgRatio) / ratio;
          if (init.y + nh > 1) {
            nh = 1 - init.y;
            nw = (nh * ratio) / imgRatio;
          }
        }
        onChangeDraftCrop({ ...init, w: nw, h: nh });
      }
    };
    const onUp = () => {
      cropDragRef.current = null;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [cropRatio, photo, onChangeDraftCrop]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => setIsDragOver(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onDropFiles(e.dataTransfer.files);
    }
  };

  const cssFilter = buildCssFilter(adjustments);
  const hasRestored = Boolean(photo?.restoredUrl);
  const effectiveAfterUrl = photo?.restoredUrl || preparedBeforeUrl;

  return (
    <div
      className="relative flex-1 min-w-0 min-h-0 overflow-hidden canvas-checker flex items-center justify-center p-6 transition-colors"
      style={isDragOver ? { boxShadow: 'inset 0 0 0 2px var(--accent)' } : undefined}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {!photo ? (
        <button
          onClick={onClickSelectFile}
          className="group flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/18 bg-black/25 px-10 py-12 text-center transition hover:border-white/35 hover:bg-black/35 cursor-pointer max-w-lg"
        >
          <div
            className="flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 transition group-hover:scale-105"
            style={{ backgroundColor: 'var(--accent-soft)' }}
          >
            <Upload className="h-7 w-7" style={{ color: 'var(--accent)' }} />
          </div>
          <p className="mt-5 text-lg font-medium text-zinc-100">{t('dropHeadline')}</p>
          <p className="mt-2 text-xs text-zinc-400">{t('dropSub')}</p>
          <p className="mt-5 inline-flex items-center gap-1.5 rounded-full border border-white/8 bg-white/5 px-3.5 py-1 text-[11px] text-zinc-400">
            <Sparkles className="h-3 w-3" style={{ color: 'var(--accent)' }} />
            {t('dropPrivacy')}
          </p>
        </button>
      ) : (
        <div
          className="relative flex h-full w-full items-center justify-center transition-transform duration-150"
          style={{ transform: `scale(${zoom / 100})` }}
        >
          <div
            ref={stageRef}
            className="relative inline-flex max-h-full max-w-full overflow-hidden rounded-lg shadow-[0_24px_60px_rgba(0,0,0,0.75)] ring-1 ring-white/12 select-none"
          >
            {preparedBeforeUrl && (
              <img
                src={preparedBeforeUrl}
                alt="Before"
                draggable={false}
                className="block max-h-[calc(100vh-14rem)] max-w-full w-auto h-auto object-contain"
              />
            )}

            {!cropActive && effectiveAfterUrl && compareMode !== 'before' && (
              <div
                className="absolute inset-0 overflow-hidden"
                style={
                  compareMode === 'split'
                    ? { clipPath: `inset(0 0 0 ${splitPos}%)` }
                    : undefined
                }
              >
                {preparedBeforeUrl && (
                  <img
                    src={preparedBeforeUrl}
                    alt=""
                    draggable={false}
                    className="absolute inset-0 h-full w-full object-contain"
                    style={{ filter: `${(cssFilter) || 'none'} var(--kiroku-pro-url, opacity(1))`.replace(/^none /, '')}}
                  />
                )}
                <img
                  src={effectiveAfterUrl}
                  alt="After"
                  draggable={false}
                  className="absolute inset-0 h-full w-full object-contain"
                  style={{
                    filter: `${(cssFilter) || 'none'} var(--kiroku-pro-url, opacity(1))`.replace(/^none /, ''),
                    opacity: hasRestored ? adjustments.blend / 100 : 1,
                  }}
                />
                {adjustments.grain > 0 && (
                  <div
                    className="pointer-events-none absolute inset-0 mix-blend-overlay"
                    style={{
                      opacity: adjustments.grain / 85,
                      backgroundImage:
                        'repeating-radial-gradient(circle at 17% 32%, rgba(255,255,255,0.4) 0, rgba(0,0,0,0.4) 1px, transparent 2px)',
                      backgroundSize: '3px 3px',
                    }}
                  />
                )}
              </div>
            )}
        <div
          data-kiroku-vignette-overlay="true"
          className="pointer-events-none absolute inset-0"
          style={{ background: 'var(--kiroku-vignette-bg, none)' }}
        />

            {!cropActive && compareMode === 'split' && (
              <>
                <div data-kiroku-split-track="true" data-kiroku-split-bar="true"
                  className="pointer-events-none absolute top-0 bottom-0 w-[1.5px] bg-white/85 shadow-[0_0_12px_rgba(0,0,0,0.8)]"
                  style={{ left: `${splitPos}%` }}
                />
                <div data-kiroku-split-track="true" data-kiroku-split-knob="true"
                  onMouseDown={() => setDraggingSplit(true)}
                  className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full border-2 border-white/90 bg-zinc-950/90 text-xs font-bold text-white shadow-xl cursor-ew-resize hover:scale-110 transition"
                  style={{
                    left: `${splitPos}%`,
                    boxShadow: '0 0 18px var(--accent-glow)',
                  }}
                >
                  ◀▶
                </div>
                <span className="pointer-events-none absolute left-3 top-3 rounded-md bg-black/65 px-2.5 py-1 text-[11px] font-medium tracking-wide text-zinc-200 backdrop-blur-sm">
                  {t('before')}
                </span>
                <span
                  className="pointer-events-none absolute right-3 top-3 rounded-md px-2.5 py-1 text-[11px] font-semibold tracking-wide text-zinc-950 shadow"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  {t('after')}
                </span>
              </>
            )}

            {cropActive && (
              <div className="absolute inset-0 bg-black/55">
                <div
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    cropDragRef.current = {
                      type: 'move',
                      startX: e.clientX,
                      startY: e.clientY,
                      initial: draftCrop,
                    };
                  }}
                  className="absolute border-2 cursor-move bg-white/5"
                  style={{
                    left: `${draftCrop.x * 100}%`,
                    top: `${draftCrop.y * 100}%`,
                    width: `${draftCrop.w * 100}%`,
                    height: `${draftCrop.h * 100}%`,
                    borderColor: 'var(--accent)',
                    boxShadow: '0 0 0 9999px rgba(0,0,0,0.45)',
                  }}
                >
                  <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                    {Array.from({ length: 9 }).map((_, idx) => (
                      <div key={idx} className="border border-white/20" />
                    ))}
                  </div>
                  <div
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      cropDragRef.current = {
                        type: 'se',
                        startX: e.clientX,
                        startY: e.clientY,
                        initial: draftCrop,
                      };
                    }}
                    className="absolute -bottom-2 -right-2 h-5 w-5 rounded-full border-2 border-zinc-950 cursor-nwse-resize shadow-lg"
                    style={{ backgroundColor: 'var(--accent)' }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {isProcessing && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/65 backdrop-blur-sm">
          <div className="w-80 rounded-2xl border border-white/12 bg-[#14151a]/95 p-6 text-center shadow-2xl">
            <Loader2
              className="mx-auto h-9 w-9 animate-spin"
              style={{ color: 'var(--accent)' }}
            />
            <p className="mt-3.5 text-sm font-medium text-white">
              {restoreProgress?.stage || t('running')}
            </p>
            <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${restoreProgress?.percent ?? 10}%`,
                  backgroundColor: 'var(--accent)',
                }}
              />
            </div>
            <p className="mt-2 font-mono text-xs text-zinc-400">
              {restoreProgress?.percent ?? 0}%
            </p>
            <button
              onClick={onCancelRestore}
              className="mt-4 rounded-lg border border-white/15 px-4 py-1.5 text-xs text-zinc-300 hover:bg-white/10 cursor-pointer"
            >
              {t('cancel')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
