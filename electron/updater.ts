import { app, shell } from 'electron';
import fs from 'fs';
import path from 'path';
import http from 'http';
import https from 'https';

export const CONOHA_BASE_URL = 'https://arayashiki.link/apps/bareq/kiroku/';
export const CONOHA_MANIFEST_URL = `${CONOHA_BASE_URL}version.json`;

export interface ConohaManifest {
  version: string;
  releaseDate?: string;
  notes?: string[];
  downloads?: {
    mac_arm64?: string;
    mac_x64?: string;
    win_x64?: string;
  };
}

export interface UpdateCheckResult {
  ok: boolean;
  currentVersion: string;
  latestVersion: string;
  isLatest: boolean;
  hasUpdate: boolean;
  releaseDate: string;
  notes: string[];
  downloadUrl: string;
  fileName: string;
  platformKey: 'mac_arm64' | 'mac_x64' | 'win_x64';
  serverUrl: string;
  error?: string;
}

function getCurrentVersion(): string {
  try {
    const pkgPath = path.join(app.getAppPath(), 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg.version) return String(pkg.version);
    }
  } catch {
    // fallback
  }
  return app.getVersion() || '3.7.0';
}

function getPlatformKey(): 'mac_arm64' | 'mac_x64' | 'win_x64' {
  if (process.platform === 'darwin') {
    return process.arch === 'arm64' ? 'mac_arm64' : 'mac_x64';
  }
  return 'win_x64';
}

function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

function fetchText(targetUrl: string, redirects = 5): Promise<string> {
  return new Promise((resolve, reject) => {
    const client = targetUrl.startsWith('https') ? https : http;
    const req = client.get(
      targetUrl,
      {
        headers: {
          'User-Agent': `Kiroku/${getCurrentVersion()}`,
          'Cache-Control': 'no-cache',
        },
        timeout: 15000,
      },
      (res) => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location && redirects > 0) {
          const nextUrl = new URL(res.headers.location, targetUrl).toString();
          res.resume();
          fetchText(nextUrl, redirects - 1).then(resolve, reject);
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          reject(new Error(`サーバー応答エラー (HTTP ${status})`));
          return;
        }
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      }
    );
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('更新サーバーへの接続がタイムアウトしました'));
    });
    req.on('error', (err) => reject(err));
  });
}

export async function checkConohaUpdate(): Promise<UpdateCheckResult> {
  const currentVersion = getCurrentVersion();
  const platformKey = getPlatformKey();

  try {
    const raw = await fetchText(`${CONOHA_MANIFEST_URL}?t=${Date.now()}`);
    const manifest: ConohaManifest = JSON.parse(raw);
    const latestVersion = String(manifest.version || currentVersion).replace(/^v/i, '');
    const cmp = compareSemver(latestVersion, currentVersion);
    const hasUpdate = cmp > 0;
    const isLatest = cmp <= 0;

    const fallbackName =
      platformKey === 'mac_arm64'
        ? `Kiroku-${latestVersion}-mac-arm64.dmg`
        : platformKey === 'mac_x64'
          ? `Kiroku-${latestVersion}-mac-x64.dmg`
          : `Kiroku-${latestVersion}-win-x64.zip`;

    const downloadUrl =
      manifest.downloads?.[platformKey] || `${CONOHA_BASE_URL}${fallbackName}`;
    const fileName = path.basename(new URL(downloadUrl).pathname) || fallbackName;

    return {
      ok: true,
      currentVersion,
      latestVersion,
      isLatest,
      hasUpdate,
      releaseDate: manifest.releaseDate || '',
      notes: Array.isArray(manifest.notes) ? manifest.notes : [],
      downloadUrl,
      fileName,
      platformKey,
      serverUrl: CONOHA_BASE_URL,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      currentVersion,
      latestVersion: currentVersion,
      isLatest: true,
      hasUpdate: false,
      releaseDate: '',
      notes: [],
      downloadUrl: '',
      fileName: '',
      platformKey,
      serverUrl: CONOHA_BASE_URL,
      error: `更新情報を取得できませんでした（${msg}）。ConoHaサーバーに version.json が配置されているか確認してください。`,
    };
  }
}

export function downloadConohaUpdate(
  downloadUrl: string,
  fileName: string,
  onProgress?: (p: {
    percent: number;
    receivedBytes: number;
    totalBytes: number;
    stage: string;
  }) => void
): Promise<{ savedPath: string; fileName: string }> {
  const downloadsDir = app.getPath('downloads');
  const safeName = path.basename(fileName || 'Kiroku-update.dmg');
  const savedPath = path.join(downloadsDir, safeName);
  const tempPath = `${savedPath}.download`;

  const runDownload = (urlStr: string, redirects: number): Promise<{ savedPath: string; fileName: string }> =>
    new Promise((resolve, reject) => {
      const client = urlStr.startsWith('https') ? https : http;
      const req = client.get(
        urlStr,
        {
          headers: { 'User-Agent': `Kiroku/${getCurrentVersion()}` },
          timeout: 30000,
        },
        (res) => {
          const status = res.statusCode || 0;
          if ([301, 302, 303, 307, 308].includes(status) && res.headers.location && redirects > 0) {
            const nextUrl = new URL(res.headers.location, urlStr).toString();
            res.resume();
            runDownload(nextUrl, redirects - 1).then(resolve, reject);
            return;
          }
          if (status < 200 || status >= 300) {
            res.resume();
            reject(new Error(`ダウンロードエラー (HTTP ${status})`));
            return;
          }

          const totalBytes = parseInt(res.headers['content-length'] || '0', 10) || 0;
          let receivedBytes = 0;
          const out = fs.createWriteStream(tempPath);

          onProgress?.({
            percent: 1,
            receivedBytes: 0,
            totalBytes,
            stage: `${safeName} をダウンロード中...`,
          });

          res.on('data', (chunk: Buffer) => {
            receivedBytes += chunk.length;
            const percent =
              totalBytes > 0
                ? Math.min(99, Math.round((receivedBytes / totalBytes) * 100))
                : 50;
            onProgress?.({
              percent,
              receivedBytes,
              totalBytes,
              stage: `${safeName} をダウンロード中...`,
            });
          });

          res.pipe(out);

          out.on('finish', () => {
            out.close(() => {
              try {
                if (fs.existsSync(savedPath)) fs.unlinkSync(savedPath);
                fs.renameSync(tempPath, savedPath);
                onProgress?.({
                  percent: 100,
                  receivedBytes: totalBytes || receivedBytes,
                  totalBytes: totalBytes || receivedBytes,
                  stage: '更新データのダウンロードが完了しました！',
                });
                resolve({ savedPath, fileName: safeName });
              } catch (e) {
                reject(e);
              }
            });
          });

          out.on('error', (err) => {
            try {
              if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
            } catch {}
            reject(err);
          });
        }
      );

      req.on('timeout', () => {
        req.destroy();
        reject(new Error('ダウンロードがタイムアウトしました'));
      });
      req.on('error', (err) => reject(err));
    });

  return runDownload(downloadUrl, 5);
}

export async function openDownloadedUpdate(filePath: string): Promise<boolean> {
  if (!filePath || !fs.existsSync(filePath)) return false;
  const errMsg = await shell.openPath(filePath);
  return errMsg === '';
}

export function revealDownloadedUpdate(filePath: string): boolean {
  if (!filePath || !fs.existsSync(filePath)) return false;
  shell.showItemInFolder(filePath);
  return true;
}
