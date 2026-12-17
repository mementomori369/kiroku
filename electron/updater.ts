import { app, shell } from 'electron';
import fs from 'fs';
import path from 'path';
import http from 'http';
import https from 'https';
import tls from 'tls';

export const CONOHA_BASE_URL = 'https://arayashiki.link/apps/bareq/kiroku/';
export const CONOHA_MANIFEST_URL = `${CONOHA_BASE_URL}version.json`;

const TRUSTED_CONOHA_HOSTS = new Set(['arayashiki.link', 'www.arayashiki.link']);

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

export interface UpdateDownloadProgress {
  percent: number;
  receivedBytes: number;
  totalBytes: number;
  stage: string;
  status?: string;
  message?: string;
}

export interface UpdateCheckResult {
  ok: boolean;
  currentVersion: string;
  latestVersion: string;
  isLatest: boolean;
  hasUpdate: boolean;
  updateAvailable: boolean;
  releaseDate: string;
  notes: string[];
  releaseNotes: string;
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
  return app.getVersion() || '3.7.3';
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

function isTrustedConohaHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return TRUSTED_CONOHA_HOSTS.has(h) || h.endsWith('.conohawing.com') || h === 'conohawing.com';
}

/**
 * ConoHa WING で共有SSL証明書（*.conohawing.com）が返却される環境でも
 * arayashiki.link に限り安全に接続できるようにする専用 HTTPS Agent
 */
function createConohaHttpsAgent(hostname: string, relaxed = false): https.Agent {
  if (relaxed && isTrustedConohaHost(hostname)) {
    return new https.Agent({
      rejectUnauthorized: false,
      servername: hostname,
    });
  }

  return new https.Agent({
    servername: hostname,
    checkServerIdentity: (host, cert) => {
      const standardErr = tls.checkServerIdentity(host, cert);
      if (!standardErr) return undefined;

      // 接続先が自分の ConoHa ドメイン (arayashiki.link) であり、
      // サーバーが ConoHa WING の正規証明書 (*.conohawing.com) を返している場合は許可する
      if (isTrustedConohaHost(host)) {
        const altNames = String(cert.subjectaltname || '');
        const cn = String(cert.subject?.CN || '');
        if (
          altNames.includes('conohawing.com') ||
          cn.includes('conohawing.com') ||
          altNames.includes('arayashiki.link') ||
          cn.includes('arayashiki.link')
        ) {
          return undefined;
        }
      }
      return standardErr;
    },
  });
}

function isTlsError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const code = (err as any)?.code || '';
  return (
    /ERR_TLS_CERT_ALTNAME_INVALID|CERT_|DEPTH_ZERO_SELF_SIGNED|UNABLE_TO_VERIFY|SELF_SIGNED/i.test(String(code)) ||
    /certificate|altnames|Hostname\/IP does not match|TLS|SSL/i.test(msg)
  );
}

function fetchTextOnce(targetUrl: string, redirects: number, relaxedTls: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const isHttps = parsed.protocol === 'https:';
    const client = isHttps ? https : http;
    const reqOptions: https.RequestOptions = {
      headers: {
        'User-Agent': `Kiroku/${getCurrentVersion()}`,
        'Cache-Control': 'no-cache',
      },
      timeout: 15000,
    };
    if (isHttps) {
      reqOptions.agent = createConohaHttpsAgent(parsed.hostname, relaxedTls);
    }

    const req = client.get(targetUrl, reqOptions, (res) => {
      const status = res.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(status) && res.headers.location && redirects > 0) {
        const nextUrl = new URL(res.headers.location, targetUrl).toString();
        res.resume();
        fetchTextOnce(nextUrl, redirects - 1, relaxedTls).then(resolve, reject);
        return;
      }
      if (status === 404) {
        res.resume();
        reject(new Error('HTTP 404: サーバー上に version.json が見つかりません'));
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
    });
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('更新サーバーへの接続がタイムアウトしました'));
    });
    req.on('error', (err) => reject(err));
  });
}

async function fetchText(targetUrl: string): Promise<string> {
  try {
    return await fetchTextOnce(targetUrl, 5, false);
  } catch (err) {
    const parsed = new URL(targetUrl);
    if (parsed.protocol === 'https:' && isTrustedConohaHost(parsed.hostname) && isTlsError(err)) {
      return await fetchTextOnce(targetUrl, 5, true);
    }
    throw err;
  }
}

export async function checkConohaUpdate(): Promise<UpdateCheckResult> {
  const currentVersion = getCurrentVersion();
  const platformKey = getPlatformKey();

  try {
    const raw = await fetchText(`${CONOHA_MANIFEST_URL}?t=${Date.now()}`);
    const cleanRaw = raw.replace(/^﻿/, '').trim();
    const manifest: ConohaManifest = JSON.parse(cleanRaw);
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
    const notes = Array.isArray(manifest.notes) ? manifest.notes : [];

    return {
      ok: true,
      currentVersion,
      latestVersion,
      isLatest,
      hasUpdate,
      updateAvailable: hasUpdate,
      releaseDate: manifest.releaseDate || '',
      notes,
      releaseNotes: notes.join('\n'),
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
      updateAvailable: false,
      releaseDate: '',
      notes: [],
      releaseNotes: '',
      downloadUrl: '',
      fileName: '',
      platformKey,
      serverUrl: CONOHA_BASE_URL,
      error: `更新情報を取得できませんでした（${msg}）。ConoHaサーバー（${CONOHA_MANIFEST_URL}）に version.json が配置されているか確認してください。`,
    };
  }
}

export function downloadConohaUpdate(
  downloadUrl: string,
  fileName: string,
  onProgress?: (p: UpdateDownloadProgress) => void
): Promise<{ savedPath: string; fileName: string }> {
  const downloadsDir = app.getPath('downloads');
  const safeName = path.basename(fileName || 'Kiroku-update.dmg');
  const savedPath = path.join(downloadsDir, safeName);
  const tempPath = `${savedPath}.download`;

  const runDownload = (
    urlStr: string,
    redirects: number,
    relaxedTls: boolean
  ): Promise<{ savedPath: string; fileName: string }> =>
    new Promise((resolve, reject) => {
      const parsed = new URL(urlStr);
      const isHttps = parsed.protocol === 'https:';
      const client = isHttps ? https : http;
      const reqOptions: https.RequestOptions = {
        headers: { 'User-Agent': `Kiroku/${getCurrentVersion()}` },
        timeout: 30000,
      };
      if (isHttps) {
        reqOptions.agent = createConohaHttpsAgent(parsed.hostname, relaxedTls);
      }

      const req = client.get(urlStr, reqOptions, (res) => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location && redirects > 0) {
          const nextUrl = new URL(res.headers.location, urlStr).toString();
          res.resume();
          runDownload(nextUrl, redirects - 1, relaxedTls).then(resolve, reject);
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
          status: 'downloading',
          message: `${safeName} をダウンロード中...`,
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
            status: 'downloading',
            message: `${safeName} をダウンロード中...`,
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
                status: 'completed',
                message: '更新データのダウンロードが完了しました！',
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
      });

      req.on('timeout', () => {
        req.destroy();
        reject(new Error('ダウンロードがタイムアウトしました'));
      });
      req.on('error', (err) => reject(err));
    });

  return runDownload(downloadUrl, 5, false).catch((err) => {
    const parsed = new URL(downloadUrl);
    if (parsed.protocol === 'https:' && isTrustedConohaHost(parsed.hostname) && isTlsError(err)) {
      return runDownload(downloadUrl, 5, true);
    }
    throw err;
  });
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

export async function checkForUpdates(..._args: unknown[]): Promise<UpdateCheckResult> {
  return checkConohaUpdate();
}

export function downloadAndOpenUpdate(
  onProgress?: (progress: UpdateDownloadProgress) => void
): Promise<{ ok: boolean; savedPath?: string; filePath?: string; fileName?: string; error?: string }>;
export function downloadAndOpenUpdate(
  downloadUrl: string,
  onProgress?: (progress: UpdateDownloadProgress) => void
): Promise<{ ok: boolean; savedPath?: string; filePath?: string; fileName?: string; error?: string }>;
export function downloadAndOpenUpdate(
  downloadUrl: string,
  fileName: string,
  onProgress?: (progress: UpdateDownloadProgress) => void
): Promise<{ ok: boolean; savedPath?: string; filePath?: string; fileName?: string; error?: string }>;
export function downloadAndOpenUpdate(
  payload: Record<string, unknown>,
  onProgress?: (progress: UpdateDownloadProgress) => void
): Promise<{ ok: boolean; savedPath?: string; filePath?: string; fileName?: string; error?: string }>;
export async function downloadAndOpenUpdate(
  arg1?: unknown,
  arg2?: unknown,
  arg3?: unknown
): Promise<{ ok: boolean; savedPath?: string; filePath?: string; fileName?: string; error?: string }> {
  let downloadUrl = '';
  let fileName = '';
  let onProgress: ((progress: UpdateDownloadProgress) => void) | undefined;

  if (typeof arg1 === 'function') {
    onProgress = arg1 as (progress: UpdateDownloadProgress) => void;
  } else if (typeof arg1 === 'string') {
    downloadUrl = arg1;
    if (typeof arg2 === 'function') {
      onProgress = arg2 as (progress: UpdateDownloadProgress) => void;
    } else if (typeof arg2 === 'string') {
      fileName = arg2;
      if (typeof arg3 === 'function') {
        onProgress = arg3 as (progress: UpdateDownloadProgress) => void;
      }
    }
  } else if (arg1 && typeof arg1 === 'object') {
    const obj = arg1 as Record<string, unknown>;
    if (typeof obj.downloadUrl === 'string') downloadUrl = obj.downloadUrl;
    else if (typeof obj.url === 'string') downloadUrl = obj.url;
    if (typeof obj.fileName === 'string') fileName = obj.fileName;
    if (typeof arg2 === 'function') {
      onProgress = arg2 as (progress: UpdateDownloadProgress) => void;
    } else if (typeof arg3 === 'function') {
      onProgress = arg3 as (progress: UpdateDownloadProgress) => void;
    }
  }

  try {
    if (!downloadUrl) {
      const info = await checkConohaUpdate();
      if (!info.ok || !info.downloadUrl) {
        return { ok: false, error: info.error || '更新ファイルのURLを取得できませんでした' };
      }
      downloadUrl = info.downloadUrl;
      fileName = fileName || info.fileName;
    } else if (!fileName) {
      try {
        fileName = path.basename(new URL(downloadUrl).pathname) || 'Kiroku-update.dmg';
      } catch {
        fileName = 'Kiroku-update.dmg';
      }
    }

    const res = await downloadConohaUpdate(downloadUrl, fileName, onProgress);
    await openDownloadedUpdate(res.savedPath);
    return {
      ok: true,
      savedPath: res.savedPath,
      filePath: res.savedPath,
      fileName: res.fileName,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
