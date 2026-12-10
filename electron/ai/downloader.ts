import { app } from 'electron';
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export interface DownloadProgress {
  phase: 'downloading' | 'extracting' | 'done' | 'error';
  percent: number;
  message: string;
}

export interface EngineStatus {
  installed: boolean;
  binaryPath: string | null;
  modelsDir: string | null;
  engineDir: string;
}

const RELEASE_URLS: Record<string, string> = {
  darwin:
    'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesrgan-ncnn-vulkan-20220424-macos.zip',
  win32:
    'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesrgan-ncnn-vulkan-20220424-windows.zip',
};

function getEngineDir(): string {
  return path.join(app.getPath('userData'), 'ai-engines', 'realesrgan');
}

function getBinaryName(): string {
  return process.platform === 'win32'
    ? 'realesrgan-ncnn-vulkan.exe'
    : 'realesrgan-ncnn-vulkan';
}

function findFileRecursive(dir: string, targetName: string): string | null {
  if (!fs.existsSync(dir)) return null;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isFile() && entry.name.toLowerCase() === targetName.toLowerCase()) {
      return fullPath;
    }
    if (entry.isDirectory()) {
      const found = findFileRecursive(fullPath, targetName);
      if (found) return found;
    }
  }
  return null;
}

export function getEngineStatus(): EngineStatus {
  const engineDir = getEngineDir();
  const binaryPath = findFileRecursive(engineDir, getBinaryName());
  if (!binaryPath) {
    return { installed: false, binaryPath: null, modelsDir: null, engineDir };
  }
  const modelsDir = path.join(path.dirname(binaryPath), 'models');
  const hasModels = fs.existsSync(modelsDir);
  return {
    installed: hasModels,
    binaryPath: hasModels ? binaryPath : null,
    modelsDir: hasModels ? modelsDir : null,
    engineDir,
  };
}

export async function downloadRealEsrgan(
  onProgress: (progress: DownloadProgress) => void
): Promise<EngineStatus> {
  const url = RELEASE_URLS[process.platform];
  if (!url) {
    throw new Error(`Unsupported platform: ${process.platform}`);
  }

  const engineDir = getEngineDir();
  fs.mkdirSync(engineDir, { recursive: true });
  const zipPath = path.join(engineDir, 'realesrgan.zip');

  onProgress({
    phase: 'downloading',
    percent: 0,
    message: 'AIエンジンをダウンロード中...',
  });

  const response = await fetch(url);
  if (!response.ok || !response.body) {
    throw new Error(`Download failed: HTTP ${response.status}`);
  }

  const totalBytes = Number(response.headers.get('content-length') || 0);
  const reader = response.body.getReader();
  const fileStream = fs.createWriteStream(zipPath);

  let receivedBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        fileStream.write(Buffer.from(value));
        receivedBytes += value.length;
        if (totalBytes > 0) {
          const percent = Math.min(85, Math.round((receivedBytes / totalBytes) * 85));
          onProgress({
            phase: 'downloading',
            percent,
            message: `ダウンロード中... (${Math.round(receivedBytes / 1024 / 1024)}MB / ${Math.round(totalBytes / 1024 / 1024)}MB)`,
          });
        }
      }
    }
  } finally {
    await new Promise<void>((resolve, reject) => {
      fileStream.end(() => resolve());
      fileStream.on('error', reject);
    });
  }

  onProgress({
    phase: 'extracting',
    percent: 90,
    message: 'AIエンジンを展開・セットアップ中...',
  });

  if (process.platform === 'win32') {
    const safeZip = zipPath.replace(/'/g, "''");
    const safeDir = engineDir.replace(/'/g, "''");
    await execFileAsync('powershell.exe', [
      '-NoProfile',
      '-Command',
      `Expand-Archive -Path '${safeZip}' -DestinationPath '${safeDir}' -Force`,
    ]);
  } else {
    await execFileAsync('unzip', ['-o', zipPath, '-d', engineDir]);
  }

  if (fs.existsSync(zipPath)) {
    fs.unlinkSync(zipPath);
  }

  const status = getEngineStatus();
  if (!status.installed || !status.binaryPath) {
    throw new Error('展開後にAI実行ファイルが見つかりませんでした。');
  }

  if (process.platform !== 'win32') {
    fs.chmodSync(status.binaryPath, 0o755);
  }

  onProgress({
    phase: 'done',
    percent: 100,
    message: 'セットアップ完了！',
  });

  return status;
}
