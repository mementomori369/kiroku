import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  net,
  protocol,
  screen,
  shell,
} from 'electron';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { downloadRealEsrgan, getEngineStatus } from './ai/downloader';
import { cancelCurrentRestore, runRealEsrgan } from './ai/engine';
import { checkForUpdates, downloadAndOpenUpdate } from './updater';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'kiroku-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      bypassCSP: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;

function createWindow() {
  const isMac = process.platform === 'darwin';
  const isWin = process.platform === 'win32';

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 660,
    title: 'Kiroku',
    backgroundColor: '#00000000',
    ...(isMac
      ? {
          titleBarStyle: 'hiddenInset',
          vibrancy: 'under-window',
          visualEffectState: 'active',
        }
      : {}),
    ...(isWin
      ? {
          backgroundMaterial: 'acrylic',
          autoHideMenuBar: true,
        }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const isDev = process.env.NODE_ENV === 'development';
  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function getDefaultSaveDir(): string {
  const dir = path.join(app.getPath('desktop'), 'Kiroku_完成');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function buildSafeFileName(baseName: string): string {
  const clean = path.parse(baseName || 'photo').name.replace(/[\\/:*?"<>|]/g, '_');
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '_',
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('');
  return `${clean}_Kiroku_${stamp}.png`;
}

function applyWindowSizeKeepPosition(
  win: BrowserWindow,
  preset: 'standard' | 'large'
) {
  const bounds = win.getBounds();
  const { workArea } = screen.getDisplayMatching(bounds);

  const targetW =
    preset === 'standard'
      ? Math.min(1280, workArea.width - 40)
      : Math.min(1600, workArea.width - 20);
  const targetH =
    preset === 'standard'
      ? Math.min(820, workArea.height - 40)
      : Math.min(1000, workArea.height - 20);

  let nextX = bounds.x;
  let nextY = bounds.y;

  if (nextX + targetW > workArea.x + workArea.width) {
    nextX = workArea.x + workArea.width - targetW;
  }
  if (nextY + targetH > workArea.y + workArea.height) {
    nextY = workArea.y + workArea.height - targetH;
  }
  if (nextX < workArea.x) nextX = workArea.x;
  if (nextY < workArea.y) nextY = workArea.y;

  win.setBounds(
    {
      x: Math.round(nextX),
      y: Math.round(nextY),
      width: Math.round(targetW),
      height: Math.round(targetH),
    },
    false
  );
}

app.whenReady().then(() => {
  protocol.handle('kiroku-media', (request) => {
    const url = new URL(request.url);
    const filePath = decodeURIComponent(url.searchParams.get('path') || '');
    return net.fetch(pathToFileURL(filePath).toString());
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('system:info', () => ({
  platform: process.platform,
  version: app.getVersion(),
}));

ipcMain.handle('system:open-external', (_event, url: string) => {
  shell.openExternal(url);
});

ipcMain.handle('engine:status', () => getEngineStatus());

ipcMain.handle('engine:download', async () => {
  return await downloadRealEsrgan((progress) => {
    mainWindow?.webContents.send('engine:download-progress', progress);
  });
});

ipcMain.handle('updater:check', async () => {
  return await checkForUpdates();
});

ipcMain.handle(
  'updater:download',
  async (_event, payload: { downloadUrl: string; assetName: string }) => {
    return await downloadAndOpenUpdate(
      payload.downloadUrl,
      payload.assetName,
      (progress) => {
        mainWindow?.webContents.send('updater:download-progress', progress);
      }
    );
  }
);

ipcMain.handle('dialog:open-image', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '写真を選択 / Select Photo',
    properties: ['openFile', 'multiSelections'],
    filters: [
      {
        name: 'Images',
        extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'tiff', 'tif'],
      },
    ],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths;
});

ipcMain.handle('ai:restore', async (_event, payload) => {
  return await runRealEsrgan(payload, (progress) => {
    mainWindow?.webContents.send('ai:restore-progress', progress);
  });
});

ipcMain.handle('ai:cancel', () => cancelCurrentRestore());

ipcMain.handle(
  'file:save-quick',
  async (_event, payload: { imageDataBase64: string; baseName: string }) => {
    const dir = getDefaultSaveDir();
    const filePath = path.join(dir, buildSafeFileName(payload.baseName));
    const clean = payload.imageDataBase64.replace(/^data:image\/\w+;base64,/, '');
    fs.writeFileSync(filePath, Buffer.from(clean, 'base64'));
    return { saved: true, filePath };
  }
);

ipcMain.handle(
  'file:save-as',
  async (_event, payload: { imageDataBase64: string; baseName: string }) => {
    if (!mainWindow) return { saved: false, filePath: null };
    const defaultPath = path.join(
      getDefaultSaveDir(),
      buildSafeFileName(payload.baseName)
    );
    const result = await dialog.showSaveDialog(mainWindow, {
      title: '復元した写真を保存 / Save Restored Photo',
      defaultPath,
      filters: [{ name: 'PNG Image', extensions: ['png'] }],
    });
    if (result.canceled || !result.filePath) {
      return { saved: false, filePath: null };
    }
    const clean = payload.imageDataBase64.replace(/^data:image\/\w+;base64,/, '');
    fs.writeFileSync(result.filePath, Buffer.from(clean, 'base64'));
    return { saved: true, filePath: result.filePath };
  }
);

ipcMain.handle('file:show-in-folder', (_event, filePath: string) => {
  shell.showItemInFolder(filePath);
});

ipcMain.handle(
  'window:set-preset',
  (_event, preset: 'standard' | 'large' | 'fullscreen') => {
    if (!mainWindow) return;
    if (preset === 'fullscreen') {
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
      return;
    }
    if (mainWindow.isFullScreen()) {
      mainWindow.once('leave-full-screen', () => {
        if (mainWindow) applyWindowSizeKeepPosition(mainWindow, preset);
      });
      mainWindow.setFullScreen(false);
    } else {
      applyWindowSizeKeepPosition(mainWindow, preset);
    }
  }
);
