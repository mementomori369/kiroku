import './winNativeFix';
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
import sharp from 'sharp';
import { pathToFileURL } from 'url';
import { downloadRealEsrgan, getEngineStatus } from './ai/downloader';
import { cancelCurrentRestore, runRealEsrgan } from './ai/engine';
import {
  getColorizerStatus,
  importLocalColorizerModel,
  runDDColor,
} from './ai/colorizer';
import { applyFullFrame50Look, isMonochromeImage, prepareForFullFrameUpscale } from './ai/fullframe50';
import { runDenoise, runInpaint, runAutoTrimBorder, runStraighten } from './ai/retouch';
import { getFaceModelStatus, importLocalFaceModel, runFaceRestore } from './ai/faceRestore';
import { checkConohaUpdate, downloadConohaUpdate, downloadAndInstallConohaUpdate, openDownloadedUpdate, revealDownloadedUpdate } from './updater';
import { generateLocalDepthMap, saveVideoFile } from './ai/videoGen';
import { checkForUpdates, downloadAndOpenUpdate } from './updater';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'kiroku-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      bypassCSP: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;

function createWindow() {
  const isMac = process.platform === 'darwin';
  const isWin = process.platform === 'win32';

  /* KIROKU_MEDIUM_WINDOW_INIT */
  const _wa = screen.getPrimaryDisplay().workAreaSize;
  const _medW = Math.max(1160, Math.min(1380, Math.round(_wa.width * 0.72)));
  const _medH = Math.max(740, Math.min(860, Math.round(_wa.height * 0.78)));
  mainWindow = new BrowserWindow({
    width: _medW,
    height: _medH,
    center: true,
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

  /* KIROKU_DEFAULT_MEDIUM_WIN */
  if (mainWindow) {
    applyWindowSizeKeepPosition(mainWindow, 'large');
    mainWindow.center();
  }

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
  /* KIROKU_COLORIZED_HANDLER_START */
  try {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
          "Access-Control-Allow-Headers": "*",
        },
      });
    }
    const _u = new URL(request.url);
    const _candRaw =
      _u.searchParams.get("path") ||
      _u.searchParams.get("file") ||
      _u.searchParams.get("p") ||
      decodeURIComponent(_u.pathname);
    let _cand = _candRaw || "";
    while (_cand.startsWith("//")) _cand = _cand.slice(1);
    if (_cand && (_u.hostname === "colorized" || path.basename(_cand).startsWith("colorized_"))) {
      const _tempDir = path.join(app.getPath("temp"), "kiroku");
      if (fs.existsSync(_cand) && fs.existsSync(_tempDir)) {
        const _realFile = fs.realpathSync(_cand);
        const _realDir = fs.realpathSync(_tempDir);
        if (_realFile.startsWith(_realDir)) {
          const _raw = fs.readFileSync(_realFile);
          const _ab = _raw.buffer.slice(_raw.byteOffset, _raw.byteOffset + _raw.byteLength);
          return new Response(_ab as ArrayBuffer, {
            status: 200,
            headers: {
              "Content-Type": "image/png",
              "Cache-Control": "no-store",
              "Access-Control-Allow-Origin": "*",
            },
          });
        }
      }
    }
  } catch (e) {
    console.error("[kiroku-media] colorized error:", e);
  }
  /* KIROKU_COLORIZED_HANDLER_END */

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
  return await downloadRealEsrgan((progress: any) => {
    mainWindow?.webContents.send('engine:download-progress', progress);
  });
});

ipcMain.handle('colorizer:status', () => getColorizerStatus());
ipcMain.handle('face:status', () => getFaceModelStatus());
ipcMain.handle('face:select-model', async () => importLocalFaceModel(mainWindow));
ipcMain.handle('update:check', async () => checkConohaUpdate());
ipcMain.handle('update:download', async (_ev, payload: { downloadUrl: string; fileName: string }) =>
  downloadConohaUpdate(payload.downloadUrl, payload.fileName, (progress: any) => {
    mainWindow?.webContents.send('update:progress', progress);
  })
);
ipcMain.handle('update:install', async (_ev, payload: { downloadUrl: string; fileName: string }) =>
  downloadAndInstallConohaUpdate(payload.downloadUrl, payload.fileName, (progress: any) => {
    mainWindow?.webContents.send('update:progress', progress);
  })
);
ipcMain.handle('update:open', async (_ev, filePath: string) => openDownloadedUpdate(filePath));
ipcMain.handle('update:reveal', async (_ev, filePath: string) => revealDownloadedUpdate(filePath));
ipcMain.handle('video:depth-map', async (_ev, imageDataBase64: string) => generateLocalDepthMap(imageDataBase64));
ipcMain.handle('video:save', async (_ev, payload: any) => saveVideoFile(mainWindow, payload));

ipcMain.handle('colorizer:select-model', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'DDColorモデル（ddcolor.onnx）を選択',
    properties: ['openFile'],
    filters: [{ name: 'ONNX Model', extensions: ['onnx'] }],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return importLocalColorizerModel(result.filePaths[0]);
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
      (progress: any) => {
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
  const mode: string = payload.mode || 'upscale';

  if (mode === 'denoise') {
    return await runDenoise(payload.imageDataBase64, payload.strength ?? 50, (progress: any) => {
      mainWindow?.webContents.send('ai:restore-progress', progress);
    });
  }

  if (mode === 'face') {
    return await runFaceRestore(payload.imageDataBase64, (progress: any) => {
      mainWindow?.webContents.send('ai:restore-progress', progress);
    });
  }

  if (mode === 'inpaint') {
    return await runInpaint(payload.imageDataBase64, payload.maskDataBase64 || '', (progress: any) => {
      mainWindow?.webContents.send('ai:restore-progress', progress);
    });
  }

  if (mode === 'trim') {
    return await runAutoTrimBorder(payload.imageDataBase64, (progress: any) => {
      mainWindow?.webContents.send('ai:restore-progress', progress);
    });
  }

  if (mode === 'straighten') {
    return await runStraighten(payload.imageDataBase64, payload.angle ?? 0, (progress: any) => {
      mainWindow?.webContents.send('ai:restore-progress', progress);
    });
  }

  if (mode === 'fullframe50') {
    let workingBase64 = payload.imageDataBase64;
    const mono = await isMonochromeImage(workingBase64);
    if (mono && getColorizerStatus().installed) {
      const colorRes = await runDDColor(workingBase64, (progress: any) => {
        mainWindow?.webContents.send('ai:restore-progress', {
          percent: Math.round(progress.percent * 0.30),
          stage: `[1/3 カラー化] ${progress.stage}`,
        });
      });
      workingBase64 = `data:image/png;base64,${fs.readFileSync(colorRes.outputPath).toString('base64')}`;
    }

    mainWindow?.webContents.send('ai:restore-progress', {
      percent: 32,
      stage: '[2/3 50mm超解像] 高精細ディテールを再構成中...',
    });
    const prepBase64 = await prepareForFullFrameUpscale(workingBase64);
    const upRes = await runRealEsrgan(
      {
        ...payload,
        imageDataBase64: prepBase64,
        scale: 2,
        model: 'realesrgan-x4plus',
      },
      (progress: any) => {
        mainWindow?.webContents.send('ai:restore-progress', {
          percent: 32 + Math.round(progress.percent * 0.40),
          stage: `[2/3 50mm超解像] ${progress.stage}`,
        });
      }
    );

    const ffRes = await applyFullFrame50Look(upRes.outputPath, (progress: any) => {
      mainWindow?.webContents.send('ai:restore-progress', {
        percent: progress.percent,
        stage: `[3/3 光学リマスター] ${progress.stage}`,
      });
    });

    return {
      ok: true,
      success: true,
      outputPath: ffRes.outputPath,
      width: ffRes.width,
      height: ffRes.height,
    };
  }

  if (mode === "colorize") {
    const t0 = Date.now();
    const colorRes = await runDDColor(payload.imageDataBase64, (progress: any) => {
      mainWindow?.webContents.send("ai:restore-progress", progress);
    });
    const mediaUrl = "kiroku-media://colorized?path=" + encodeURIComponent(colorRes.outputPath) + "&t=" + Date.now();
    return {
      ok: true,
      success: true,
      outputPath: colorRes.outputPath,
      restoredPath: colorRes.outputPath,
      filePath: colorRes.outputPath,
      outputFile: colorRes.outputPath,
      restoredUrl: mediaUrl,
      outputUrl: mediaUrl,
      imageUrl: mediaUrl,
      resultUrl: mediaUrl,
      mediaUrl,
      fileUrl: mediaUrl,
      url: mediaUrl,
      dataUrl: mediaUrl,
      restoredDataUrl: mediaUrl,
      width: colorRes.width,
      height: colorRes.height,
      elapsedMs: Date.now() - t0,

    };
  }

  if (mode === 'both') {
    const colorRes = await runDDColor(payload.imageDataBase64, (progress: any) => {
      mainWindow?.webContents.send('ai:restore-progress', {
        percent: Math.round(progress.percent * 0.5),
        stage: `[1/2 カラー化] ${progress.stage}`,
      });
    });

    const colorizedBase64 = `data:image/png;base64,${fs
      .readFileSync(colorRes.outputPath)
      .toString('base64')}`;

    return await runRealEsrgan(
      {
        ...payload,
        imageDataBase64: colorizedBase64,
      },
      (progress: any) => {
        mainWindow?.webContents.send('ai:restore-progress', {
          percent: 50 + Math.round(progress.percent * 0.5),
          stage: `[2/2 高画質化] ${progress.stage}`,
        });
      }
    );
  }

  return await runRealEsrgan(payload, (progress: any) => {
    mainWindow?.webContents.send('ai:restore-progress', progress);
  });
});

ipcMain.handle('ai:cancel', () => cancelCurrentRestore());

ipcMain.handle(
  'file:save-quick',
  async (
    _event,
    payload: { imageDataBase64: string; baseName: string; sourcePath?: string | null }
  ) => {
    const clean = payload.imageDataBase64.replace(/^data:image\/\w+;base64,/, '');
    const buf = Buffer.from(clean, 'base64');

    let targetDir = getDefaultSaveDir();
    if (payload.sourcePath && fs.existsSync(path.dirname(payload.sourcePath))) {
      targetDir = path.dirname(payload.sourcePath);
    }

    const stem = path.parse(payload.baseName || 'photo').name.replace(/[<>:"/\\|?*]+/g, '_');
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    let filePath = path.join(targetDir, `${stem}_kiroku_${stamp}.png`);
    let seq = 1;
    while (fs.existsSync(filePath)) {
      filePath = path.join(targetDir, `${stem}_kiroku_${stamp}_${seq++}.png`);
    }

    fs.writeFileSync(filePath, buf);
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


ipcMain.handle(
  'file:save-overwrite',
  async (
    _event,
    payload: { imageDataBase64: string; baseName: string; sourcePath?: string | null }
  ) => {
    if (!mainWindow) return { saved: false, filePath: null, canceled: true };
    const clean = payload.imageDataBase64.replace(/^data:image\/\w+;base64,/, '');
    const rawPngBuf = Buffer.from(clean, 'base64');

    let targetPath = payload.sourcePath && fs.existsSync(payload.sourcePath) ? payload.sourcePath : null;

    if (!targetPath) {
      const defaultPath = path.join(getDefaultSaveDir(), buildSafeFileName(payload.baseName));
      const res = await dialog.showSaveDialog(mainWindow, {
        title: '上書き保存先を選択 / Select File to Overwrite',
        defaultPath,
        filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      });
      if (res.canceled || !res.filePath) {
        return { saved: false, filePath: null, canceled: true };
      }
      targetPath = res.filePath;
    } else {
      const confirm = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        buttons: ['キャンセル', '元データを消して上書き保存'],
        defaultId: 0,
        cancelId: 0,
        title: '上書き保存の確認',
        message: '元の写真データを上書き保存しますか？',
        detail: `保存先: ${targetPath}\n\n※この操作を実行すると、元の写真データは完全に消去され元に戻せなくなります。`,
      });
      if (confirm.response !== 1) {
        return { saved: false, filePath: null, canceled: true };
      }
    }

    const ext = path.extname(targetPath).toLowerCase();
    if (ext === '.jpg' || ext === '.jpeg') {
      await sharp(rawPngBuf).jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toFile(targetPath);
    } else if (ext === '.webp') {
      await sharp(rawPngBuf).webp({ quality: 95 }).toFile(targetPath);
    } else {
      fs.writeFileSync(targetPath, rawPngBuf);
    }
    return { saved: true, filePath: targetPath };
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
