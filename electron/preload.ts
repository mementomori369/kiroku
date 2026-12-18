import { contextBridge, ipcRenderer, webUtils } from 'electron';

export interface DownloadProgress {
  phase: 'downloading' | 'extracting' | 'done' | 'error';
  percent: number;
  message: string;
}

export interface RestoreProgress {
  percent: number;
  stage: string;
}

export interface UpdateDownloadProgress {
  percent: number;
  downloadedMB: number;
  totalMB: number;
}

contextBridge.exposeInMainWorld('kirokuAPI', {
  getSystemInfo: () => ipcRenderer.invoke('system:info'),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),

  checkEngineStatus: () => ipcRenderer.invoke('engine:status'),
  downloadEngine: () => ipcRenderer.invoke('engine:download'),
  onDownloadProgress: (callback: (progress: DownloadProgress) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, data: DownloadProgress) =>
      callback(data);
    ipcRenderer.on('engine:download-progress', listener);
    return () => ipcRenderer.removeListener('engine:download-progress', listener);
  },

  checkColorizerStatus: () => ipcRenderer.invoke('colorizer:status'),
  selectColorizerModel: () => ipcRenderer.invoke('colorizer:select-model'),
  checkFaceModelStatus: () => ipcRenderer.invoke('face:status'),
  selectFaceModel: () => ipcRenderer.invoke('face:select-model'),
  checkConohaUpdate: () => ipcRenderer.invoke('update:check'),
  downloadConohaUpdate: (downloadUrl: string, fileName: string) =>
    ipcRenderer.invoke('update:download', { downloadUrl, fileName }),
  installConohaUpdate: (downloadUrl: string, fileName: string) =>
    ipcRenderer.invoke('update:install', { downloadUrl, fileName }),
  openDownloadedUpdate: (filePath: string) => ipcRenderer.invoke('update:open', filePath),
  revealDownloadedUpdate: (filePath: string) => ipcRenderer.invoke('update:reveal', filePath),
  onUpdateProgress: (cb: (p: any) => void) => {
    const listener = (_: any, p: any) => cb(p);
    ipcRenderer.on('update:progress', listener);
    return () => ipcRenderer.removeListener('update:progress', listener);
  },
  generateLocalDepthMap: (imageDataBase64: string) =>
    ipcRenderer.invoke('video:depth-map', imageDataBase64),
  saveVideoFile: (payload: any) => ipcRenderer.invoke('video:save', payload),

  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: (payload: { downloadUrl: string; assetName: string }) =>
    ipcRenderer.invoke('updater:download', payload),
  onUpdateDownloadProgress: (callback: (progress: UpdateDownloadProgress) => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: UpdateDownloadProgress
    ) => callback(data);
    ipcRenderer.on('updater:download-progress', listener);
    return () => ipcRenderer.removeListener('updater:download-progress', listener);
  },
  openExternalUrl: (url: string) => ipcRenderer.invoke('system:open-external', url),

  selectImageFile: () => ipcRenderer.invoke('dialog:open-image'),

  runRestore: (payload: {
    imageDataBase64: string;
    scale: 2 | 4;
    model?: 'realesrgan-x4plus' | 'realesrgan-x4plus-anime';
    mode?: string;
    strength?: number;
    angle?: number;
    maskDataBase64?: string;
  }) => ipcRenderer.invoke('ai:restore', payload),
  cancelRestore: () => ipcRenderer.invoke('ai:cancel'),
  onRestoreProgress: (callback: (progress: RestoreProgress) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, data: RestoreProgress) =>
      callback(data);
    ipcRenderer.on('ai:restore-progress', listener);
    return () => ipcRenderer.removeListener('ai:restore-progress', listener);
  },

  saveQuick: (payload: { imageDataBase64: string; baseName: string; sourcePath?: string | null }) =>
    ipcRenderer.invoke('file:save-quick', payload),
  saveAs: (payload: { imageDataBase64: string; baseName: string }) =>
    ipcRenderer.invoke('file:save-as', payload),
  saveOverwrite: (payload: { imageDataBase64: string; baseName: string; sourcePath?: string | null }) =>
    ipcRenderer.invoke('file:save-overwrite', payload),
  showInFolder: (filePath: string) =>
    ipcRenderer.invoke('file:show-in-folder', filePath),

  setWindowPreset: (preset: 'standard' | 'large' | 'fullscreen') =>
    ipcRenderer.invoke('window:set-preset', preset),
});
