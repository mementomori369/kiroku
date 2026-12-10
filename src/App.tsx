import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Check,
  Crop,
  Download,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Palette,
  PanelLeft,
  PanelRight,
  RefreshCw,
  RotateCw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AccentPresetId,
  Adjustments,
  CropRatioId,
  CropRect,
  DownloadProgress,
  EngineStatus,
  FontScale,
  Lang,
  PhotoItem,
  RestoreProgress,
  WindowPreset,
  UpdateCheckResult,
  UpdateDownloadProgress,
} from './types';
import {
  analyzeAutoColorAdjustments,
  composeFinalBase64,
  loadImage,
  playCompletionChime,
  renderCroppedRotatedBase64,
  urlToBlobUrl,
} from './utils/imageProcessor';
import { CompareCanvas } from './components/CompareCanvas';
import { SetupModal } from './components/SetupModal';
import { UpdateModal } from './components/UpdateModal';
import { LicenseModal } from './components/LicenseModal';

const ACCENT_PRESETS: { id: AccentPresetId; name: string; hex: string }[] = [
  { id: 'amber', name: '琥珀 Amber Gold', hex: '#f5bc5e' },
  { id: 'crimson', name: '紅 Ruby Crimson', hex: '#f25f72' },
  { id: 'indigo', name: '蒼 Luminous Blue', hex: '#7aa4ff' },
  { id: 'sage', name: '翡翠 Emerald Sage', hex: '#5ed4a5' },
  { id: 'silver', name: '白銀 Pearl Silver', hex: '#eef2f7' },
];

const DEFAULT_LEFT_WIDTH = 272;
const DEFAULT_RIGHT_WIDTH = 304;

const DEFAULT_ADJUSTMENTS: Adjustments = {
  blend: 100,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  warmth: 0,
  grain: 0,
};

function readPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`kiroku_${key}`);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function savePref<T>(key: string, value: T) {
  try {
    localStorage.setItem(`kiroku_${key}`, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const IconWinStandard = () => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
    <rect x="3" y="4" width="10" height="8" rx="1.5" />
    <line x1="3" y1="6.5" x2="13" y2="6.5" strokeOpacity="0.6" />
  </svg>
);

const IconWinLarge = () => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
    <rect x="1.5" y="2.5" width="13" height="11" rx="1.8" />
    <line x1="1.5" y1="5.5" x2="14.5" y2="5.5" strokeOpacity="0.6" />
  </svg>
);

const IconWinFullscreen = () => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5.5 2.5H2.5V5.5" />
    <path d="M10.5 2.5H13.5V5.5" />
    <path d="M5.5 13.5H2.5V10.5" />
    <path d="M10.5 13.5H13.5V10.5" />
  </svg>
);

export default function App() {
  const { t, i18n } = useTranslation();

  const [isMac, setIsMac] = useState(true);
  const [appVersion, setAppVersion] = useState("1.0.0");
  const [updateOpen, setUpdateOpen] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [updateDlProgress, setUpdateDlProgress] = useState<UpdateDownloadProgress | null>(null);
  const [downloadedUpdatePath, setDownloadedUpdatePath] = useState<string | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [engineStatus, setEngineStatus] = useState<EngineStatus | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [dlProgress, setDlProgress] = useState<DownloadProgress | null>(null);
  const [dlError, setDlError] = useState<string | null>(null);

  const [lang, setLang] = useState<Lang>('ja');
  const [fontScale, setFontScale] = useState<FontScale>(() =>
    readPref<FontScale>('fontScale', 'md')
  );
  const [activeWinPreset, setActiveWinPreset] = useState<WindowPreset>('standard');
  const [accentHex, setAccentHex] = useState<string>(() =>
    readPref<string>('accentHex', '#f5bc5e')
  );
  const [bgOpacity, setBgOpacity] = useState<number>(() =>
    readPref<number>('bgOpacity', 80)
  );
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() =>
    readPref<boolean>('soundEnabled', true)
  );
  const [themePopoverOpen, setThemePopoverOpen] = useState(false);
  const [licenseOpen, setLicenseOpen] = useState(false);

  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [leftWidth, setLeftWidth] = useState<number>(() =>
    readPref<number>('leftWidth', DEFAULT_LEFT_WIDTH)
  );
  const [rightWidth, setRightWidth] = useState<number>(() =>
    readPref<number>('rightWidth', DEFAULT_RIGHT_WIDTH)
  );
  const [resizingSide, setResizingSide] = useState<'left' | 'right' | null>(null);
  const resizeStartRef = useRef<{ x: number; startW: number } | null>(null);

  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [compareMode, setCompareMode] = useState<'split' | 'after' | 'before'>('split');
  const [zoom, setZoom] = useState(100);
  const [scale, setScale] = useState<2 | 4>(2);
  const [aiModel, setAiModel] = useState<'realesrgan-x4plus' | 'realesrgan-x4plus-anime'>(
    'realesrgan-x4plus'
  );
  const [adjustments, setAdjustments] = useState<Adjustments>(DEFAULT_ADJUSTMENTS);

  const [cropActive, setCropActive] = useState(false);
  const [cropRatio, setCropRatio] = useState<CropRatioId>('free');
  const [draftCrop, setDraftCrop] = useState<CropRect>({
    x: 0.1,
    y: 0.1,
    w: 0.8,
    h: 0.8,
  });

  const [isProcessing, setIsProcessing] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState<RestoreProgress | null>(null);
  const [toast, setToast] = useState<{ text: string; folderPath?: string } | null>(null);

  const activePhoto = useMemo(
    () => photos.find((p) => p.id === activeId) || null,
    [photos, activeId]
  );

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--accent', accentHex);
    root.style.setProperty('--accent-soft', hexToRgba(accentHex, 0.18));
    root.style.setProperty('--accent-glow', hexToRgba(accentHex, 0.44));
    root.style.setProperty('--bg-alpha', String(bgOpacity / 100));
    root.style.setProperty(
      '--panel-alpha',
      String(Math.max(0.35, (bgOpacity / 100) * 0.82))
    );
    const pxMap: Record<FontScale, string> = {
      sm: '13px',
      md: '14.5px',
      lg: '16.5px',
      xl: '19px',
    };
    root.style.setProperty('--ui-font-size', pxMap[fontScale]);

    savePref('accentHex', accentHex);
    savePref('bgOpacity', bgOpacity);
    savePref('fontScale', fontScale);
    savePref('soundEnabled', soundEnabled);
  }, [accentHex, bgOpacity, fontScale, soundEnabled]);

  useEffect(() => {
    savePref('leftWidth', leftWidth);
  }, [leftWidth]);

  useEffect(() => {
    savePref('rightWidth', rightWidth);
  }, [rightWidth]);

  useEffect(() => {
    if (!resizingSide) return;
    document.body.style.cursor = 'col-resize';
    const onMove = (e: MouseEvent) => {
      if (!resizeStartRef.current) return;
      const dx = e.clientX - resizeStartRef.current.x;
      if (resizingSide === 'left') {
        const next = Math.max(210, Math.min(460, resizeStartRef.current.startW + dx));
        setLeftWidth(next);
      } else {
        const next = Math.max(240, Math.min(500, resizeStartRef.current.startW - dx));
        setRightWidth(next);
      }
    };
    const onUp = () => {
      setResizingSide(null);
      resizeStartRef.current = null;
      document.body.style.cursor = '';
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      document.body.style.cursor = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [resizingSide]);

  useEffect(() => {
    if (!window.kirokuAPI) return;
    window.kirokuAPI.getSystemInfo().then((info) => {
      setIsMac(info.platform === 'darwin');
      setAppVersion(info.version || "1.0.0");
    });
    window.kirokuAPI.checkForUpdates().then((res) => {
      setUpdateResult(res);
    }).catch(() => {});
    window.kirokuAPI.checkEngineStatus().then((st) => {
      setEngineStatus(st);
      if (!st.installed) {
        setSetupOpen(true);
      }
    });

    const offDl = window.kirokuAPI.onDownloadProgress((p) => setDlProgress(p));
    const offRestore = window.kirokuAPI.onRestoreProgress((p) => setRestoreProgress(p));
    const offUpd = window.kirokuAPI.onUpdateDownloadProgress((p) => setUpdateDlProgress(p));
    return () => {
      offDl();
      offRestore();
      offUpd();
    };
  }, []);

  const showToast = (text: string, folderPath?: string) => {
    setToast({ text, folderPath });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 6500);
  };

  const handleCheckUpdates = async (openDialog = true) => {
    if (!window.kirokuAPI) return;
    if (openDialog) setUpdateOpen(true);
    setCheckingUpdate(true);
    setUpdateError(null);
    try {
      const res = await window.kirokuAPI.checkForUpdates();
      setUpdateResult(res);
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleDownloadUpdate = async () => {
    if (!window.kirokuAPI || !updateResult?.downloadUrl || !updateResult?.assetName) return;
    setDownloadingUpdate(true);
    setUpdateError(null);
    setUpdateDlProgress({ percent: 0, downloadedMB: 0, totalMB: 0 });
    try {
      const res = await window.kirokuAPI.downloadUpdate({
        downloadUrl: updateResult.downloadUrl,
        assetName: updateResult.assetName,
      });
      setDownloadedUpdatePath(res.filePath);
      if (soundEnabled) playCompletionChime();
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingUpdate(false);
    }
  };

  const toggleLang = () => {
    const next: Lang = lang === 'ja' ? 'en' : 'ja';
    setLang(next);
    i18n.changeLanguage(next);
  };

  const handleStartDownload = async () => {
    if (!window.kirokuAPI) return;
    setDownloading(true);
    setDlError(null);
    try {
      const st = await window.kirokuAPI.downloadEngine();
      setEngineStatus(st);
      setSetupOpen(false);
      if (soundEnabled) playCompletionChime();
    } catch (err) {
      setDlError(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloading(false);
    }
  };

  const addPhotoFromBlob = async (name: string, blobUrl: string) => {
    const img = await loadImage(blobUrl);
    const item: PhotoItem = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name,
      originalUrl: blobUrl,
      restoredUrl: null,
      width: img.naturalWidth,
      height: img.naturalHeight,
      rotation: 0,
      crop: null,
      lastSavedPath: null,
    };
    setPhotos((prev) => [item, ...prev]);
    setActiveId(item.id);
    setZoom(100);
    setCropActive(false);
    setAdjustments(DEFAULT_ADJUSTMENTS);
  };

  const handleSelectFiles = async () => {
    if (!window.kirokuAPI) return;
    const paths = await window.kirokuAPI.selectImageFile();
    if (!paths || paths.length === 0) return;
    for (const filePath of paths) {
      const mediaUrl = `kiroku-media://local/?path=${encodeURIComponent(filePath)}`;
      const blobUrl = await urlToBlobUrl(mediaUrl);
      const name = filePath.split(/[/\\]/).pop() || 'photo.png';
      await addPhotoFromBlob(name, blobUrl);
    }
  };

  const handleDropFiles = async (files: FileList) => {
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      const blobUrl = URL.createObjectURL(file);
      await addPhotoFromBlob(file.name, blobUrl);
    }
  };

  const updateActivePhoto = (patch: Partial<PhotoItem>) => {
    if (!activeId) return;
    setPhotos((prev) => prev.map((p) => (p.id === activeId ? { ...p, ...patch } : p)));
  };

  const handleRotate = () => {
    if (!activePhoto) return;
    const next = ((activePhoto.rotation + 90) % 360) as 0 | 90 | 180 | 270;
    updateActivePhoto({ rotation: next, restoredUrl: null });
  };

  const handleOpenCrop = () => {
    if (!activePhoto) return;
    setDraftCrop(activePhoto.crop || { x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
    setCropRatio('free');
    setCropActive(true);
  };

  const handleApplyCrop = () => {
    updateActivePhoto({ crop: draftCrop, restoredUrl: null });
    setCropActive(false);
  };

  const handleAutoColor = async () => {
    if (!activePhoto) return;
    const suggestion = await analyzeAutoColorAdjustments(activePhoto.restoredUrl || activePhoto.originalUrl);
    setAdjustments((prev) => ({ ...prev, ...suggestion }));
    showToast("退色・黄ばみを自動補正しました（v1.1新機能）");
  };

  const handleResetCrop = () => {
    updateActivePhoto({ crop: null, restoredUrl: null });
    setCropActive(false);
  };

  const handleRunRestore = async (preset?: {
    scale: 2 | 4;
    adjustments?: Partial<Adjustments>;
  }) => {
    if (!activePhoto || !window.kirokuAPI) return;
    if (!engineStatus?.installed) {
      setSetupOpen(true);
      return;
    }

    const useScale = preset?.scale ?? scale;
    if (preset) {
      setScale(preset.scale);
      setAdjustments({ ...DEFAULT_ADJUSTMENTS, ...(preset.adjustments || {}) });
    }

    setCropActive(false);
    setIsProcessing(true);
    setRestoreProgress({ percent: 5, stage: t('running') });

    try {
      const preparedBase64 = await renderCroppedRotatedBase64(
        activePhoto.originalUrl,
        activePhoto.rotation,
        activePhoto.crop
      );

      const res = await window.kirokuAPI.runRestore({
        imageDataBase64: preparedBase64,
        scale: useScale,
        model: aiModel,
      });

      const mediaUrl = `kiroku-media://local/?path=${encodeURIComponent(res.outputPath)}`;
      const blobUrl = await urlToBlobUrl(mediaUrl);
      updateActivePhoto({ restoredUrl: blobUrl });
      setCompareMode('split');
      if (soundEnabled) playCompletionChime();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('CANCELLED')) {
        showToast(msg);
      }
    } finally {
      setIsProcessing(false);
      setRestoreProgress(null);
    }
  };

  const handleCancelRestore = async () => {
    await window.kirokuAPI?.cancelRestore();
  };

  const handleSave = async (kind: 'quick' | 'as') => {
    if (!activePhoto || !window.kirokuAPI) return;
    const finalBase64 = await composeFinalBase64({
      originalUrl: activePhoto.originalUrl,
      restoredUrl: activePhoto.restoredUrl,
      rotation: activePhoto.rotation,
      crop: activePhoto.crop,
      adjustments,
    });

    const result =
      kind === 'quick'
        ? await window.kirokuAPI.saveQuick({
            imageDataBase64: finalBase64,
            baseName: activePhoto.name,
          })
        : await window.kirokuAPI.saveAs({
            imageDataBase64: finalBase64,
            baseName: activePhoto.name,
          });

    if (result.saved && result.filePath) {
      updateActivePhoto({ lastSavedPath: result.filePath });
      showToast(t('savedToast'), result.filePath);
    }
  };

  const handleWindowPreset = (preset: WindowPreset) => {
    setActiveWinPreset(preset);
    window.kirokuAPI?.setWindowPreset(preset);
  };

  const cropRatios: { id: CropRatioId; label: string }[] = [
    { id: 'free', label: t('cropFree') },
    { id: '1:1', label: '1:1' },
    { id: '4:3', label: '4:3' },
    { id: '16:9', label: '16:9' },
    { id: 'L', label: t('cropL') },
    { id: '2L', label: t('crop2L') },
    { id: 'postcard', label: t('cropPostcard') },
    { id: 'A4', label: t('cropA4') },
  ];

  const presets: {
    id: string;
    title: string;
    desc: string;
    scale: 2 | 4;
    adjustments?: Partial<Adjustments>;
  }[] = [
    {
      id: 'crisp',
      title: t('presetCrisp'),
      desc: t('presetCrispDesc'),
      scale: 2,
    },
    {
      id: 'print',
      title: t('presetPrint'),
      desc: t('presetPrintDesc'),
      scale: 4,
    },
    {
      id: 'vivid',
      title: t('presetVivid'),
      desc: t('presetVividDesc'),
      scale: 2,
      adjustments: { brightness: 104, contrast: 116, saturation: 124, warmth: -4, grain: 0 },
    },
    {
      id: 'vintage',
      title: t('presetVintage'),
      desc: t('presetVintageDesc'),
      scale: 2,
      adjustments: { brightness: 102, contrast: 106, saturation: 96, warmth: 12, grain: 14 },
    },
    {
      id: 'mono',
      title: t('presetMono'),
      desc: t('presetMonoDesc'),
      scale: 2,
      adjustments: { brightness: 102, contrast: 124, saturation: 0, warmth: 0, grain: 10 },
    },
  ];

  return (
    <div className="kiroku-shell flex h-screen w-screen flex-col text-zinc-100">
      <header
        className="titlebar-drag relative z-30 flex h-[50px] shrink-0 items-center justify-between border-b border-white/8 bg-black/25 pr-[14px]"
        style={{ paddingLeft: isMac ? '82px' : '16px' }}
      >
        <div className="titlebar-no-drag flex items-center gap-[10px]">
          <div className="flex items-center gap-[8px]">
            <span
              className="h-[10px] w-[10px] rounded-full shadow-sm"
              style={{
                backgroundColor: 'var(--accent)',
                boxShadow: '0 0 14px var(--accent-glow)',
              }}
            />
            <span className="text-[15px] font-semibold tracking-[0.18em] text-white uppercase">
              Kiroku
            </span>
          </div>

          <button
            onClick={() => setLeftOpen((v) => !v)}
            className="flex h-[30px] w-[30px] items-center justify-center rounded-[8px] text-zinc-400 hover:bg-white/8 hover:text-white cursor-pointer"
            title="Left Panel"
          >
            <PanelLeft size={16} />
          </button>

          <button
            onClick={() => handleCheckUpdates(true)}
            className="inline-flex h-[28px] items-center gap-[6px] rounded-full border border-white/10 bg-white/5 px-[10px] text-[11px] text-zinc-300 hover:bg-white/10 cursor-pointer"
            title="アップデートを確認"
          >
            {updateResult?.status === 'update-available' ? (
              <>
                <span className="h-[6px] w-[6px] rounded-full animate-pulse" style={{ backgroundColor: 'var(--accent)' }} />
                <span style={{ color: 'var(--accent)', fontWeight: 600 }}>v{updateResult.latestVersion} 更新あり</span>
              </>
            ) : (
              <span className="font-mono text-zinc-400">v{appVersion}</span>
            )}
          </button>

          <button
            onClick={() => !engineStatus?.installed && setSetupOpen(true)}
            className="hidden sm:inline-flex h-[28px] items-center gap-[6px] rounded-full border border-white/10 bg-white/5 px-[10px] text-[11px] text-zinc-300 hover:bg-white/10 cursor-pointer"
          >
            <span
              className={`h-[6px] w-[6px] rounded-full ${
                engineStatus?.installed ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
              }`}
            />
            <span>{engineStatus?.installed ? t('engineReady') : t('engineMissing')}</span>
          </button>
        </div>

        <div className="titlebar-no-drag flex items-center gap-[8px]">
          <div className="flex h-[30px] items-center rounded-[8px] border border-white/10 bg-black/30 p-[2px]">
            {(
              [
                ['sm', t('fontSm')],
                ['md', t('fontMd')],
                ['lg', t('fontLg')],
                ['xl', t('fontXl')],
              ] as const
            ).map(([sz, label]) => (
              <button
                key={sz}
                onClick={() => setFontScale(sz)}
                className={`flex h-[24px] min-w-[28px] items-center justify-center rounded-[6px] px-[7px] text-[11px] leading-none transition cursor-pointer ${
                  fontScale === sz
                    ? 'text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
                style={fontScale === sz ? { backgroundColor: 'var(--accent)' } : undefined}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="hidden md:flex h-[30px] items-center rounded-[8px] border border-white/10 bg-black/30 p-[2px]">
            <button
              onClick={() => handleWindowPreset('standard')}
              title={t('winStandard')}
              className={`flex h-[24px] w-[28px] items-center justify-center rounded-[6px] transition cursor-pointer ${
                activeWinPreset === 'standard'
                  ? 'bg-white/15 text-white'
                  : 'text-zinc-400 hover:bg-white/10 hover:text-white'
              }`}
            >
              <IconWinStandard />
            </button>
            <button
              onClick={() => handleWindowPreset('large')}
              title={t('winLarge')}
              className={`flex h-[24px] w-[28px] items-center justify-center rounded-[6px] transition cursor-pointer ${
                activeWinPreset === 'large'
                  ? 'bg-white/15 text-white'
                  : 'text-zinc-400 hover:bg-white/10 hover:text-white'
              }`}
            >
              <IconWinLarge />
            </button>
            <button
              onClick={() => handleWindowPreset('fullscreen')}
              title={t('winFull')}
              className={`flex h-[24px] w-[28px] items-center justify-center rounded-[6px] transition cursor-pointer ${
                activeWinPreset === 'fullscreen'
                  ? 'bg-white/15 text-white'
                  : 'text-zinc-400 hover:bg-white/10 hover:text-white'
              }`}
            >
              <IconWinFullscreen />
            </button>
          </div>

          <div className="relative">
            <button
              onClick={() => setThemePopoverOpen((v) => !v)}
              className="flex h-[30px] w-[34px] items-center justify-center rounded-[8px] border border-white/10 bg-black/30 text-zinc-200 hover:bg-white/10 cursor-pointer"
              title={t('themeTitle')}
            >
              <Palette size={15} style={{ color: 'var(--accent)' }} />
            </button>

            {themePopoverOpen && (
              <div className="absolute right-0 mt-[8px] w-[288px] rounded-[16px] border border-white/12 bg-[#16171d]/95 p-[16px] shadow-2xl backdrop-blur-xl">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-white">
                    {t('themeTitle')}
                  </span>
                  <button
                    onClick={() => setThemePopoverOpen(false)}
                    className="rounded p-[4px] text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>

                <p className="mt-[12px] text-[11px] text-zinc-400">{t('accentLabel')}</p>
                <div className="mt-[8px] flex items-center gap-[8px]">
                  {ACCENT_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => setAccentHex(p.hex)}
                      title={p.name}
                      className={`h-[28px] w-[28px] rounded-full border-2 transition hover:scale-110 cursor-pointer ${
                        accentHex.toLowerCase() === p.hex.toLowerCase()
                          ? 'border-white scale-110'
                          : 'border-transparent'
                      }`}
                      style={{ backgroundColor: p.hex }}
                    />
                  ))}
                  <label
                    title="Custom Color"
                    className="flex h-[28px] w-[28px] items-center justify-center rounded-full border border-dashed border-white/30 text-[11px] text-zinc-300 cursor-pointer hover:border-white"
                  >
                    +
                    <input
                      type="color"
                      value={accentHex}
                      onChange={(e) => setAccentHex(e.target.value)}
                      className="sr-only"
                    />
                  </label>
                </div>

                <div className="mt-[16px]">
                  <div className="flex justify-between text-[11px] text-zinc-400 mb-[6px]">
                    <span>{t('opacityLabel')}</span>
                    <span className="font-mono text-zinc-200">{bgOpacity}%</span>
                  </div>
                  <input
                    type="range"
                    min={40}
                    max={100}
                    value={bgOpacity}
                    onChange={(e) => setBgOpacity(Number(e.target.value))}
                    className="kiroku-range w-full"
                  />
                  <div className="mt-[4px] flex justify-between text-[10px] text-zinc-500">
                    <span>{t('opacityClear')}</span>
                    <span>{t('opacitySolid')}</span>
                  </div>
                </div>

                <div className="mt-[16px] flex items-center justify-between border-t border-white/8 pt-[12px]">
                  <span className="text-[12px] text-zinc-300">{t('soundLabel')}</span>
                  <button
                    onClick={() => setSoundEnabled((v) => !v)}
                    className="flex items-center gap-[6px] rounded-[8px] border border-white/10 bg-white/5 px-[10px] py-[4px] text-[12px] text-zinc-200 hover:bg-white/10 cursor-pointer"
                  >
                    {soundEnabled ? (
                      <Volume2 size={14} style={{ color: 'var(--accent)' }} />
                    ) : (
                      <VolumeX size={14} className="text-zinc-500" />
                    )}
                    <span>{soundEnabled ? 'ON' : 'OFF'}</span>
                  </button>
                </div>

                <div className="mt-[10px] border-t border-white/8 pt-[10px]">
                  <button
                    onClick={() => {
                      setThemePopoverOpen(false);
                      setLicenseOpen(true);
                    }}
                    className="w-full rounded-[8px] border border-white/10 bg-white/5 py-[6px] text-[11px] text-zinc-300 hover:bg-white/10 cursor-pointer"
                  >
                    オープンソースライセンス情報
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={toggleLang}
            className="flex h-[30px] items-center gap-[5px] rounded-[8px] border border-white/10 bg-black/30 px-[9px] text-[12px] font-medium text-zinc-200 hover:bg-white/10 cursor-pointer"
          >
            <Globe size={14} className="text-zinc-400" />
            <span>{lang === 'ja' ? 'JP' : 'EN'}</span>
          </button>

          <button
            onClick={() => setRightOpen((v) => !v)}
            className="flex h-[30px] w-[30px] items-center justify-center rounded-[8px] text-zinc-400 hover:bg-white/8 hover:text-white cursor-pointer"
            title="Right Panel"
          >
            <PanelRight size={16} />
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {leftOpen && (
          <>
            <aside
              style={{ width: `${leftWidth}px` }}
              className="kiroku-panel flex shrink-0 flex-col p-3.5 overflow-y-auto"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                  {t('photosTitle')}
                </h3>
                <button
                  onClick={handleSelectFiles}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-zinc-200 hover:bg-white/12 cursor-pointer shrink-0"
                >
                  <Upload className="h-3 w-3" style={{ color: 'var(--accent)' }} />
                  <span>{t('addPhoto')}</span>
                </button>
              </div>

              <div className="mt-2.5 space-y-1.5 max-h-52 overflow-y-auto pr-1">
                {photos.length === 0 ? (
                  <div className="rounded-xl border border-white/6 bg-black/20 p-4 text-center text-xs text-zinc-500">
                    <ImageIcon className="mx-auto mb-1.5 h-5 w-5 opacity-40" />
                    {t('noPhotos')}
                  </div>
                ) : (
                  photos.map((p) => {
                    const selected = p.id === activeId;
                    return (
                      <div
                        key={p.id}
                        onClick={() => {
                          setActiveId(p.id);
                          setCropActive(false);
                        }}
                        className={`group flex items-center gap-2.5 rounded-xl border p-2 transition cursor-pointer ${
                          selected
                            ? 'border-white/25 bg-white/12'
                            : 'border-transparent bg-black/20 hover:bg-white/5'
                        }`}
                      >
                        <img
                          src={p.restoredUrl || p.originalUrl}
                          alt={p.name}
                          className="h-10 w-10 shrink-0 rounded-lg object-cover bg-black/40"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-zinc-100">
                            {p.name}
                          </p>
                          <p className="text-[10px] text-zinc-400">
                            {p.width}×{p.height}
                            {p.restoredUrl && (
                              <span
                                className="ml-1.5 font-semibold"
                                style={{ color: 'var(--accent)' }}
                              >
                                AI済
                              </span>
                            )}
                          </p>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setPhotos((prev) => prev.filter((x) => x.id !== p.id));
                            if (activeId === p.id) {
                              const next = photos.find((x) => x.id !== p.id);
                              setActiveId(next?.id || null);
                            }
                          }}
                          className="opacity-0 group-hover:opacity-100 rounded p-1 text-zinc-500 hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="mt-5 border-t border-white/8 pt-4">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                  <Wand2 className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                  <span>{t('presetsTitle')}</span>
                </h3>

                <div className="mt-2.5 space-y-2">
                  {presets.map((preset) => (
                    <button
                      key={preset.id}
                      disabled={!activePhoto || isProcessing}
                      onClick={() =>
                        handleRunRestore({
                          scale: preset.scale,
                          adjustments: preset.adjustments,
                        })
                      }
                      className="w-full rounded-xl border border-white/8 bg-black/25 p-3 text-left transition hover:border-white/25 hover:bg-white/8 disabled:opacity-40 cursor-pointer"
                    >
                      <p className="text-xs font-semibold text-zinc-100">
                        {preset.title}
                      </p>
                      <p className="mt-0.5 text-[11px] text-zinc-400 leading-snug">
                        {preset.desc}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            </aside>

            <div
              title={t('resizeHint')}
              onMouseDown={(e) => {
                setResizingSide('left');
                resizeStartRef.current = { x: e.clientX, startW: leftWidth };
              }}
              onDoubleClick={() => setLeftWidth(DEFAULT_LEFT_WIDTH)}
              className={`kiroku-resizer ${resizingSide === 'left' ? 'is-dragging' : ''}`}
            />
          </>
        )}

        <CompareCanvas
          photo={activePhoto}
          compareMode={compareMode}
          zoom={zoom}
          adjustments={adjustments}
          cropActive={cropActive}
          cropRatio={cropRatio}
          draftCrop={draftCrop}
          onChangeDraftCrop={setDraftCrop}
          isProcessing={isProcessing}
          restoreProgress={restoreProgress}
          onCancelRestore={handleCancelRestore}
          onDropFiles={handleDropFiles}
          onClickSelectFile={handleSelectFiles}
        />

        {rightOpen && (
          <>
            <div
              title={t('resizeHint')}
              onMouseDown={(e) => {
                setResizingSide('right');
                resizeStartRef.current = { x: e.clientX, startW: rightWidth };
              }}
              onDoubleClick={() => setRightWidth(DEFAULT_RIGHT_WIDTH)}
              className={`kiroku-resizer ${resizingSide === 'right' ? 'is-dragging' : ''}`}
            />

            <aside
              style={{ width: `${rightWidth}px` }}
              className="kiroku-panel flex shrink-0 flex-col p-4 overflow-y-auto"
            >
              <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                <span>{t('aiSettingsTitle')}</span>
              </h3>

              <div className="mt-3 space-y-3">
                <div>
                  <p className="text-xs text-zinc-300 mb-1.5">{t('scaleLabel')}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {([2, 4] as const).map((s) => (
                      <button
                        key={s}
                        onClick={() => setScale(s)}
                        className={`rounded-xl border px-3 py-2 text-xs font-medium transition cursor-pointer ${
                          scale === s
                            ? 'text-zinc-950 font-semibold border-transparent'
                            : 'border-white/10 bg-black/25 text-zinc-300 hover:bg-white/8'
                        }`}
                        style={scale === s ? { backgroundColor: 'var(--accent)' } : undefined}
                      >
                        {s === 2 ? t('scale2x') : t('scale4x')}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-xs text-zinc-300 mb-1.5">{t('modelLabel')}</p>
                  <div className="grid grid-cols-1 gap-1.5">
                    <button
                      onClick={() => setAiModel('realesrgan-x4plus')}
                      className={`rounded-xl border px-3 py-2 text-left text-xs transition cursor-pointer ${
                        aiModel === 'realesrgan-x4plus'
                          ? 'border-white/25 bg-white/12 text-white font-medium'
                          : 'border-white/8 bg-black/25 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {t('modelPhoto')}
                    </button>
                    <button
                      onClick={() => setAiModel('realesrgan-x4plus-anime')}
                      className={`rounded-xl border px-3 py-2 text-left text-xs transition cursor-pointer ${
                        aiModel === 'realesrgan-x4plus-anime'
                          ? 'border-white/25 bg-white/12 text-white font-medium'
                          : 'border-white/8 bg-black/25 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {t('modelAnime')}
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-white/6 bg-black/20 p-3 space-y-2">
                  <p className="text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
                    {t('upcomingTitle')}
                  </p>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                    <span>{t('upcomingColor')}</span>
                    <span className="shrink-0 rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-zinc-400">
                      {t('comingSoon')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                    <span>{t('upcomingDenoise')}</span>
                    <span className="shrink-0 rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-zinc-400">
                      {t('comingSoon')}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-5 border-t border-white/8 pt-4">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                    <SlidersHorizontal
                      className="h-3.5 w-3.5"
                      style={{ color: 'var(--accent)' }}
                    />
                    <span>{t('finishTitle')}</span>
                  </h3>
                  <button
                    onClick={() => setAdjustments(DEFAULT_ADJUSTMENTS)}
                    className="rounded p-1 text-zinc-400 hover:bg-white/8 hover:text-white cursor-pointer"
                    title={t('resetAdjust')}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                </div>

                <button
                  disabled={!activePhoto || isProcessing}
                  onClick={handleAutoColor}
                  className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/8 px-3 py-2 text-xs font-medium text-white transition hover:bg-white/15 disabled:opacity-40 cursor-pointer"
                >
                  <Wand2 className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                  <span>自動色補正（黄ばみ・退色軽減）</span>
                </button>

                <div className="mt-3 space-y-3.5">
                  <div>
                    <div className="flex justify-between text-xs text-zinc-300 mb-1">
                      <span>{t('blendLabel')}</span>
                      <span className="font-mono text-zinc-400">{adjustments.blend}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={adjustments.blend}
                      onChange={(e) =>
                        setAdjustments((a) => ({ ...a, blend: Number(e.target.value) }))
                      }
                      className="kiroku-range w-full"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs text-zinc-300 mb-1">
                      <span>{t('brightnessLabel')}</span>
                      <span className="font-mono text-zinc-400">
                        {adjustments.brightness}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={70}
                      max={130}
                      value={adjustments.brightness}
                      onChange={(e) =>
                        setAdjustments((a) => ({
                          ...a,
                          brightness: Number(e.target.value),
                        }))
                      }
                      className="kiroku-range w-full"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs text-zinc-300 mb-1">
                      <span>{t('contrastLabel')}</span>
                      <span className="font-mono text-zinc-400">
                        {adjustments.contrast}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={70}
                      max={130}
                      value={adjustments.contrast}
                      onChange={(e) =>
                        setAdjustments((a) => ({
                          ...a,
                          contrast: Number(e.target.value),
                        }))
                      }
                      className="kiroku-range w-full"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs text-zinc-300 mb-1">
                      <span>{t('saturationLabel')}</span>
                      <span className="font-mono text-zinc-400">
                        {adjustments.saturation}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={160}
                      value={adjustments.saturation}
                      onChange={(e) =>
                        setAdjustments((a) => ({
                          ...a,
                          saturation: Number(e.target.value),
                        }))
                      }
                      className="kiroku-range w-full"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs text-zinc-300 mb-1">
                      <span>{t('warmthLabel')}</span>
                      <span className="font-mono text-zinc-400">
                        {adjustments.warmth > 0
                          ? `+${adjustments.warmth}`
                          : adjustments.warmth}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-30}
                      max={30}
                      value={adjustments.warmth}
                      onChange={(e) =>
                        setAdjustments((a) => ({
                          ...a,
                          warmth: Number(e.target.value),
                        }))
                      }
                      className="kiroku-range w-full"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs text-zinc-300 mb-1">
                      <span>{t('grainLabel')}</span>
                      <span className="font-mono text-zinc-400">{adjustments.grain}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={40}
                      value={adjustments.grain}
                      onChange={(e) =>
                        setAdjustments((a) => ({
                          ...a,
                          grain: Number(e.target.value),
                        }))
                      }
                      className="kiroku-range w-full"
                    />
                  </div>
                </div>
              </div>
            </aside>
          </>
        )}
      </div>

      {cropActive && (
        <div className="kiroku-dock flex flex-wrap items-center justify-center gap-2 border-t border-white/10 px-4 py-2.5">
          {cropRatios.map((r) => (
            <button
              key={r.id}
              onClick={() => setCropRatio(r.id)}
              className={`rounded-lg px-2.5 py-1 text-xs transition cursor-pointer ${
                cropRatio === r.id
                  ? 'text-zinc-950 font-semibold'
                  : 'border border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10'
              }`}
              style={cropRatio === r.id ? { backgroundColor: 'var(--accent)' } : undefined}
            >
              {r.label}
            </button>
          ))}
          <div className="mx-2 h-4 w-px bg-white/15" />
          <button
            onClick={handleApplyCrop}
            className="inline-flex items-center gap-1 rounded-lg px-3.5 py-1 text-xs font-semibold text-zinc-950 cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Check className="h-3.5 w-3.5" />
            <span>{t('cropApply')}</span>
          </button>
          <button
            onClick={handleResetCrop}
            className="rounded-lg border border-white/12 px-3 py-1 text-xs text-zinc-300 hover:bg-white/10 cursor-pointer"
          >
            {t('cropReset')}
          </button>
          <button
            onClick={() => setCropActive(false)}
            className="rounded-lg px-3 py-1 text-xs text-zinc-400 hover:text-white cursor-pointer"
          >
            {t('cropCancel')}
          </button>
        </div>
      )}

      <footer className="kiroku-dock z-20 flex flex-wrap items-center justify-between gap-3 border-t border-white/8 px-5 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center rounded-xl border border-white/10 bg-black/35 p-0.5 text-xs">
            {(
              [
                ['split', t('compareSplit')],
                ['after', t('compareAfter')],
                ['before', t('compareBefore')],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setCompareMode(id)}
                className={`rounded-lg px-2.5 py-1.5 transition cursor-pointer ${
                  compareMode === id
                    ? 'bg-white/15 text-white font-medium'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-black/30 px-2.5 py-1">
            <button
              onClick={() => setZoom((z) => Math.max(50, z - 20))}
              className="text-zinc-400 hover:text-white cursor-pointer"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <input
              type="range"
              min={50}
              max={250}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="kiroku-range w-20"
            />
            <button
              onClick={() => setZoom((z) => Math.min(250, z + 20))}
              className="text-zinc-400 hover:text-white cursor-pointer"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => setZoom(100)}
              className="ml-1 font-mono text-[11px] text-zinc-400 hover:text-white cursor-pointer"
            >
              {zoom}%
            </button>
          </div>

          <button
            disabled={!activePhoto || isProcessing}
            onClick={handleRotate}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/12 disabled:opacity-40 cursor-pointer"
          >
            <RotateCw className="h-3.5 w-3.5" />
            <span>{t('rotate')}</span>
          </button>

          <button
            disabled={!activePhoto || isProcessing}
            onClick={handleOpenCrop}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs transition disabled:opacity-40 cursor-pointer ${
              cropActive
                ? 'border-transparent text-zinc-950 font-semibold'
                : 'border-white/10 bg-white/5 text-zinc-200 hover:bg-white/12'
            }`}
            style={cropActive ? { backgroundColor: 'var(--accent)' } : undefined}
          >
            <Crop className="h-3.5 w-3.5" />
            <span>{t('crop')}</span>
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            disabled={!activePhoto || isProcessing}
            onClick={() => handleRunRestore()}
            className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-zinc-950 shadow-lg transition hover:brightness-110 disabled:opacity-40 cursor-pointer"
            style={{
              backgroundColor: 'var(--accent)',
              boxShadow: '0 6px 24px var(--accent-glow)',
            }}
          >
            <Sparkles className="h-4 w-4" />
            <span>{t('runRestore')}</span>
          </button>

          <button
            disabled={!activePhoto || isProcessing}
            onClick={() => handleSave('quick')}
            title={t('tipSaveQuick')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-medium text-white hover:bg-white/18 disabled:opacity-40 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>{t('saveQuick')}</span>
          </button>

          <button
            disabled={!activePhoto || isProcessing}
            onClick={() => handleSave('as')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-xs text-zinc-300 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{t('saveAs')}</span>
          </button>
        </div>
      </footer>

      {toast && (
        <div className="fixed bottom-20 right-6 z-40 flex items-center gap-3 rounded-2xl border border-white/15 bg-[#16171d]/95 px-4 py-3 text-xs text-zinc-100 shadow-2xl backdrop-blur-xl">
          <span>{toast.text}</span>
          {toast.folderPath && (
            <button
              onClick={() => window.kirokuAPI.showInFolder(toast.folderPath!)}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-zinc-950 cursor-pointer"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>{t('openFolder')}</span>
            </button>
          )}
        </div>
      )}

      <UpdateModal
        open={updateOpen}
        checking={checkingUpdate}
        result={updateResult}
        downloading={downloadingUpdate}
        progress={updateDlProgress}
        downloadedPath={downloadedUpdatePath}
        error={updateError}
        onCheckAgain={() => handleCheckUpdates(true)}
        onStartDownload={handleDownloadUpdate}
        onClose={() => setUpdateOpen(false)}
      />

      <LicenseModal open={licenseOpen} onClose={() => setLicenseOpen(false)} />

      <SetupModal
        open={setupOpen}
        downloading={downloading}
        progress={dlProgress}
        error={dlError}
        onStartDownload={handleStartDownload}
        onDismiss={() => setSetupOpen(false)}
      />
    </div>
  );
}
