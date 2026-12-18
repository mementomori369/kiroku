export type Lang = 'ja' | 'en';
export type FontScale = 'sm' | 'md' | 'lg' | 'xl';
export type WindowPreset = 'standard' | 'large' | 'fullscreen';
export type RestoreMode = 'upscale' | 'colorize' | 'both' | 'fullframe50' | 'denoise' | 'face' | 'inpaint' | 'trim' | 'straighten';

export type AccentPresetId = 'crimson' | 'scarlet' | 'amber' | 'rose' | 'violet' | 'indigo' | 'cyan' | 'sage' | 'lime' | 'silver' | 'custom';

export type CropRatioId =
  | 'free'
  | '1:1'
  | '4:3'
  | '16:9'
  | 'L'
  | '2L'
  | 'postcard'
  | 'A4';

export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PhotoItem {
  id: string;
  name: string;
  originalUrl: string;
  restoredUrl: string | null;
  width: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
  crop: CropRect | null;
  lastSavedPath: string | null;
  sourcePath?: string | null;
  history?: (string | null)[];
  historyIndex?: number;
}

export interface Adjustments {
  blend: number;
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  grain: number;
  sharpness?: number;
  clarity?: number;
  highlights?: number;
  shadows?: number;
  vignette?: number;
}

export interface EngineStatus {
  installed: boolean;
  binaryPath: string | null;
  modelsDir: string | null;
  engineDir: string;
}

export interface ColorizerStatus {
  installed: boolean;
  modelPath: string;
  modelDir: string;
}

export interface DownloadProgress {
  phase: 'downloading' | 'extracting' | 'done' | 'error';
  percent: number;
  message: string;
}

export interface RestoreProgress {
  percent: number;
  stage: string;
}

export interface UpdateCheckResult {
  status: 'update-available' | 'up-to-date' | 'not-configured' | 'error';
  currentVersion: string;
  latestVersion?: string;
  releaseNotes?: string;
  downloadUrl?: string;
  assetName?: string;
  releasePageUrl?: string;
  errorMessage?: string;
}

export interface UpdateDownloadProgress {
  percent: number;
  downloadedMB: number;
  totalMB: number;
}

export interface KirokuAPI {
  getSystemInfo: () => Promise<{ platform: string; version: string }>;
  getPathForFile: (file: File) => string;
  checkEngineStatus: () => Promise<EngineStatus>;
  downloadEngine: () => Promise<EngineStatus>;
  onDownloadProgress: (cb: (p: DownloadProgress) => void) => () => void;
  checkColorizerStatus: () => Promise<ColorizerStatus>;
  selectColorizerModel: () => Promise<ColorizerStatus | null>;
  checkFaceModelStatus: () => Promise<ColorizerStatus>;
  selectFaceModel: () => Promise<ColorizerStatus | null>;
  checkConohaUpdate: () => Promise<UpdateCheckResult>;
  downloadConohaUpdate: (downloadUrl: string, fileName: string) => Promise<{ savedPath: string; fileName: string }>;
  installConohaUpdate: (downloadUrl: string, fileName: string) => Promise<{ savedPath: string; fileName: string; autoRestarting: boolean; message: string }>;
  openDownloadedUpdate: (filePath: string) => Promise<boolean>;
  revealDownloadedUpdate: (filePath: string) => Promise<boolean>;
  onUpdateProgress: (cb: (p: UpdateDownloadProgress) => void) => () => void;
  generateLocalDepthMap: (imageDataBase64: string) => Promise<{ depthMapBase64: string; width: number; height: number }>;
  saveVideoFile: (payload: { videoBase64: string; ext: string; baseName: string; sourcePath?: string | null; askDialog?: boolean }) => Promise<{ saved: boolean; filePath?: string }>;
  checkForUpdates: () => Promise<UpdateCheckResult>;
  downloadUpdate: (payload: {
    downloadUrl: string;
    assetName: string;
  }) => Promise<{ filePath: string }>;
  onUpdateDownloadProgress: (cb: (p: UpdateDownloadProgress) => void) => () => void;
  openExternalUrl: (url: string) => Promise<void>;
  selectImageFile: () => Promise<string[] | null>;
  runRestore: (payload: {
    imageDataBase64: string;
    scale: 2 | 4;
    model?: 'realesrgan-x4plus' | 'realesrgan-x4plus-anime';
    mode?: RestoreMode;
    strength?: number;
    angle?: number;
    maskDataBase64?: string;
  }) => Promise<{ outputPath: string; usedOnnx?: boolean; trimmed?: boolean }>;
  cancelRestore: () => Promise<boolean>;
  onRestoreProgress: (cb: (p: RestoreProgress) => void) => () => void;
  saveQuick: (payload: {
    imageDataBase64: string;
    baseName: string;
    sourcePath?: string | null;
  }) => Promise<{ saved: boolean; filePath: string }>;
  saveAs: (payload: {
    imageDataBase64: string;
    baseName: string;
  }) => Promise<{ saved: boolean; filePath: string | null }>;
  saveOverwrite: (payload: {
    imageDataBase64: string;
    baseName: string;
    sourcePath?: string | null;
  }) => Promise<{ saved: boolean; filePath: string | null; canceled?: boolean }>;
  showInFolder: (filePath: string) => Promise<void>;
  setWindowPreset: (preset: WindowPreset) => Promise<void>;
}

declare global {
  interface Window {
    kirokuAPI: KirokuAPI;
  }
}
