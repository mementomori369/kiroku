import { app, shell } from 'electron';
import { execFile, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import http from 'http';
import https from 'https';
import tls from 'tls';

export const CONOHA_BASE_URL = 'https://arayashiki.link/apps/bareq/kiroku/';
export const CONOHA_MANIFEST_URL = `${CONOHA_BASE_URL}version.json`;
export const GITHUB_LATEST_API_URL = 'https://api.github.com/repos/mementomori369/kiroku/releases/latest';

const TRUSTED_CONOHA_HOSTS = new Set(['arayashiki.link', 'www.arayashiki.link']);

export interface ConohaManifest {
  version: string;
  releaseDate?: string;
  notes?: string[];
  downloads?: {
    mac_arm64?: string;
    mac_x64?: string;
    win_x64?: string;
    win_x64_zip?: string;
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
  source?: 'conoha' | 'github';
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
  return app.getVersion() || '3.7.7';
}

function getPlatformKey(): 'mac_arm64' | 'mac_x64' | 'win_x64' {
  if (process.platform === 'darwin') {
    return process.arch === 'arm64' ? 'mac_arm64' : 'mac_x64';
  }
  return 'win_x64';
}

function extractSemver(raw: string): string {
  const m = String(raw || '').match(/(\d+\.\d+\.\d+)/);
  return m ? m[1] : '';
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

function fetchTextOnce(
  targetUrl: string,
  redirects: number,
  relaxedTls: boolean,
  extraHeaders: Record<string, string> = {}
): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finishResolve = (val: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      resolve(val);
    };
    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      reject(err);
    };

    const parsed = new URL(targetUrl);
    const isHttps = parsed.protocol === 'https:';
    const client = isHttps ? https : http;
    const reqOptions: https.RequestOptions = {
      headers: {
        'User-Agent': `Kiroku/${getCurrentVersion()}`,
        'Cache-Control': 'no-cache',
        ...extraHeaders,
      },
      timeout: 5500,
    };
    if (isHttps && isTrustedConohaHost(parsed.hostname)) {
      reqOptions.agent = createConohaHttpsAgent(parsed.hostname, relaxedTls);
    }

    const req = client.get(targetUrl, reqOptions, (res) => {
      const status = res.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(status) && res.headers.location && redirects > 0) {
        const nextUrl = new URL(res.headers.location, targetUrl).toString();
        res.resume();
        fetchTextOnce(nextUrl, redirects - 1, relaxedTls, extraHeaders).then(finishResolve, finishReject);
        return;
      }
      if (status < 200 || status >= 300) {
        res.resume();
        const err = new Error(`HTTP ${status}`) as Error & { statusCode?: number };
        err.statusCode = status;
        finishReject(err);
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
      res.on('end', () => finishResolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', (err) => finishReject(err));
    });

    const hardTimer = setTimeout(() => {
      req.destroy();
      finishReject(new Error('TIMEOUT'));
    }, 6000);

    req.on('timeout', () => {
      req.destroy();
      finishReject(new Error('TIMEOUT'));
    });
    req.on('error', (err) => finishReject(err));
  });
}

async function fetchTextSmart(targetUrl: string, extraHeaders: Record<string, string> = {}): Promise<string> {
  try {
    return await fetchTextOnce(targetUrl, 5, false, extraHeaders);
  } catch (err) {
    const parsed = new URL(targetUrl);
    if (parsed.protocol === 'https:' && isTrustedConohaHost(parsed.hostname) && isTlsError(err)) {
      return await fetchTextOnce(targetUrl, 5, true, extraHeaders);
    }
    throw err;
  }
}

function getFallbackFileName(latestVersion: string, platformKey: 'mac_arm64' | 'mac_x64' | 'win_x64'): string {
  if (platformKey === 'mac_arm64') return `Kiroku-${latestVersion}-mac-arm64.dmg`;
  if (platformKey === 'mac_x64') return `Kiroku-${latestVersion}-mac-x64.dmg`;
  return `Kiroku-${latestVersion}-win-x64-Setup.exe`;
}

function buildLatestUpToDateResult(
  currentVersion: string,
  latestVersion: string,
  platformKey: 'mac_arm64' | 'mac_x64' | 'win_x64',
  source: 'conoha' | 'github'
): UpdateCheckResult {
  const effectiveLatest = compareSemver(latestVersion, currentVersion) > 0 ? latestVersion : currentVersion;
  return {
    ok: true,
    currentVersion,
    latestVersion: effectiveLatest,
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
    source,
  };
}

async function checkUpdateInternal(): Promise<UpdateCheckResult> {
  const currentVersion = getCurrentVersion();
  const platformKey = getPlatformKey();

  // Step 1: メイン更新サーバーを確認
  try {
    const raw = await fetchTextSmart(`${CONOHA_MANIFEST_URL}?t=${Date.now()}`);
    const cleanRaw = raw.replace(/^\uFEFF/, '').trim();
    const manifest: ConohaManifest = JSON.parse(cleanRaw);
    const latestVersion = extractSemver(String(manifest.version || currentVersion)) || currentVersion;
    const cmp = compareSemver(latestVersion, currentVersion);

    if (cmp <= 0) {
      return buildLatestUpToDateResult(currentVersion, latestVersion, platformKey, 'conoha');
    }

    const fallbackName = getFallbackFileName(latestVersion, platformKey);
    let downloadUrl = manifest.downloads?.[platformKey] || `${CONOHA_BASE_URL}${fallbackName}`;
    // Windows では常に .exe インストーラーを優先（ZIP手動解凍を不要にする）
    if (platformKey === 'win_x64' && downloadUrl.toLowerCase().endsWith('.zip')) {
      downloadUrl = `${CONOHA_BASE_URL}${fallbackName}`;
    }
    const fileName = path.basename(new URL(downloadUrl).pathname) || fallbackName;
    const notes = Array.isArray(manifest.notes) ? manifest.notes : [];

    return {
      ok: true,
      currentVersion,
      latestVersion,
      isLatest: false,
      hasUpdate: true,
      updateAvailable: true,
      releaseDate: manifest.releaseDate || '',
      notes,
      releaseNotes: notes.join('\n'),
      downloadUrl,
      fileName,
      platformKey,
      serverUrl: CONOHA_BASE_URL,
      source: 'conoha',
    };
  } catch {
    // 未配置や一時エラー時はバックアップ先へフォールバック
  }

  // Step 2: バックアップ（GitHub Releases）を確認
  try {
    const ghRaw = await fetchTextSmart(GITHUB_LATEST_API_URL, {
      Accept: 'application/vnd.github+json',
    });
    const rel = JSON.parse(ghRaw);
    const ghVer =
      extractSemver(String(rel?.tag_name || '')) ||
      extractSemver(String(rel?.name || '')) ||
      currentVersion;

    if (!ghVer || compareSemver(ghVer, currentVersion) <= 0) {
      return buildLatestUpToDateResult(currentVersion, ghVer || currentVersion, platformKey, 'github');
    }

    const assets: Array<{ name?: string; browser_download_url?: string }> = Array.isArray(rel?.assets)
      ? rel.assets
      : [];

    let matched: { name?: string; browser_download_url?: string } | undefined;
    if (platformKey === 'mac_arm64') {
      matched = assets.find((a) => /mac-arm64\.dmg$/i.test(String(a.name || '')));
    } else if (platformKey === 'mac_x64') {
      matched = assets.find((a) => /mac-x64\.dmg$/i.test(String(a.name || '')));
    } else {
      // Windows は Setup.exe（NSISインストーラー）を最優先で選択
      matched =
        assets.find((a) => /-Setup\.exe$/i.test(String(a.name || ''))) ||
        assets.find((a) => /\.exe$/i.test(String(a.name || '')));
    }

    const downloadUrl =
      matched?.browser_download_url || `${CONOHA_BASE_URL}${getFallbackFileName(ghVer, platformKey)}`;
    const fileName = matched?.name || getFallbackFileName(ghVer, platformKey);
    const bodyLines = String(rel?.body || '')
      .split(/\r?\n/)
      .map((s) => s.replace(/^[-*]\s*/, '').trim())
      .filter((s) => s && !s.startsWith('#'))
      .slice(0, 5);

    return {
      ok: true,
      currentVersion,
      latestVersion: ghVer,
      isLatest: false,
      hasUpdate: true,
      updateAvailable: true,
      releaseDate: String(rel?.published_at || '').slice(0, 10),
      notes: bodyLines,
      releaseNotes: bodyLines.join('\n'),
      downloadUrl,
      fileName,
      platformKey,
      serverUrl: CONOHA_BASE_URL,
      source: 'github',
    };
  } catch {
    return buildLatestUpToDateResult(currentVersion, currentVersion, platformKey, 'conoha');
  }
}

export async function checkConohaUpdate(): Promise<UpdateCheckResult> {
  const currentVersion = getCurrentVersion();
  const platformKey = getPlatformKey();

  const timeoutPromise = new Promise<UpdateCheckResult>((resolve) => {
    setTimeout(() => {
      resolve(buildLatestUpToDateResult(currentVersion, currentVersion, platformKey, 'conoha'));
    }, 9000);
  });

  return Promise.race([checkUpdateInternal(), timeoutPromise]);
}

function validateDownloadedInstaller(filePath: string): void {
  if (!fs.existsSync(filePath)) {
    throw new Error('更新ファイルが見つかりませんでした');
  }
  const stat = fs.statSync(filePath);
  if (stat.size < 1_000_000) {
    throw new Error('更新ファイルが破損しているか不完全です（ファイルサイズ不足）');
  }
  if (filePath.toLowerCase().endsWith('.exe')) {
    const fd = fs.openSync(filePath, 'r');
    try {
      const header = Buffer.alloc(2);
      fs.readSync(fd, header, 0, 2, 0);
      if (header[0] !== 0x4d || header[1] !== 0x5a) {
        throw new Error('有効なWindowsインストーラー(.exe)ではありません');
      }
    } finally {
      fs.closeSync(fd);
    }
  }
}

export function downloadConohaUpdate(
  downloadUrl: string,
  fileName: string,
  onProgress?: (p: UpdateDownloadProgress) => void
): Promise<{ savedPath: string; fileName: string }> {
  const cacheDir = path.join(app.getPath('temp'), 'kiroku-updater');
  fs.mkdirSync(cacheDir, { recursive: true });
  const defaultFallback = process.platform === 'win32' ? 'Kiroku-Setup.exe' : 'Kiroku-update.dmg';
  const safeName = path.basename(fileName || defaultFallback);
  const savedPath = path.join(cacheDir, safeName);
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
        timeout: 45000,
      };
      if (isHttps && isTrustedConohaHost(parsed.hostname)) {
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

        const contentType = String(res.headers['content-type'] || '').toLowerCase();
        if (contentType.includes('text/html')) {
          res.resume();
          reject(new Error('更新ファイルがまだサーバーに配置されていません'));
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
              ? Math.min(94, Math.round((receivedBytes / totalBytes) * 94))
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
              if (totalBytes > 0 && receivedBytes < totalBytes) {
                throw new Error('ダウンロードが途中で中断されました。もう一度お試しください。');
              }
              if (fs.existsSync(savedPath)) fs.unlinkSync(savedPath);
              fs.renameSync(tempPath, savedPath);
              validateDownloadedInstaller(savedPath);
              onProgress?.({
                percent: 96,
                receivedBytes: totalBytes || receivedBytes,
                totalBytes: totalBytes || receivedBytes,
                stage: '更新データを検証しました。インストールを準備しています...',
                status: 'installing',
                message: 'インストールを準備しています...',
              });
              resolve({ savedPath, fileName: safeName });
            } catch (e) {
              try {
                if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
                if (fs.existsSync(savedPath)) fs.unlinkSync(savedPath);
              } catch {}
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

function execFileAsync(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(stderr || err.message));
      } else {
        resolve(stdout);
      }
    });
  });
}

function getMacInstalledAppBundlePath(): string | null {
  if (process.platform !== 'darwin' || !app.isPackaged) return null;
  const exe = process.execPath;
  const marker = '.app/Contents/';
  const idx = exe.indexOf(marker);
  if (idx === -1) return null;
  return exe.slice(0, idx + 4);
}

/**
 * ダウンロード済みの更新ファイルをワンクリック自動適用してアプリを再起動する
 * - Windows: NSISワンクリックインストーラー(.exe)を遅延起動し、本体終了後に自動上書き＆再起動
 * - macOS: .dmgを裏でマウントして.appを自動差し替え＆再起動（開発起動時は.dmgを開く）
 */
export async function applyUpdateAndRelaunch(
  filePath: string,
  onProgress?: (p: UpdateDownloadProgress) => void
): Promise<{ ok: boolean; autoRestarting: boolean; message: string }> {
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error('更新ファイルが見つかりませんでした');
  }

  if (process.platform === 'win32' && filePath.toLowerCase().endsWith('.exe')) {
    onProgress?.({
      percent: 100,
      receivedBytes: 0,
      totalBytes: 0,
      stage: 'インストーラーを起動して自動更新・再起動します...',
      status: 'completed',
      message: '自動更新を開始します...',
    });

    // 環境変数経由でパスを渡すことで、日本語ユーザー名やスペースを含むパスでも文字化けゼロで安全起動
    const child = spawn(
      'cmd.exe',
      ['/c', 'timeout /t 2 /nobreak >nul & start "" "%KIROKU_UPDATE_EXE%"'],
      {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: {
          ...process.env,
          KIROKU_UPDATE_EXE: filePath,
        },
      }
    );
    child.unref();

    setTimeout(() => {
      app.exit(0);
    }, 450);

    return {
      ok: true,
      autoRestarting: true,
      message: '自動更新を開始しました。完了後に Kiroku が自動で再起動します。',
    };
  }

  if (process.platform === 'darwin' && filePath.toLowerCase().endsWith('.dmg')) {
    const targetApp = getMacInstalledAppBundlePath();
    if (targetApp) {
      const mountDir = path.join(app.getPath('temp'), `kiroku-mnt-${Date.now()}`);
      fs.mkdirSync(mountDir, { recursive: true });

      onProgress?.({
        percent: 98,
        receivedBytes: 0,
        totalBytes: 0,
        stage: '更新パッケージを展開してアプリを入れ替えています...',
        status: 'installing',
        message: 'アプリを更新中...',
      });

      await execFileAsync('hdiutil', [
        'attach',
        filePath,
        '-nobrowse',
        '-readonly',
        '-mountpoint',
        mountDir,
      ]);

      const entries = fs.readdirSync(mountDir);
      const appEntry = entries.find((e) => e.endsWith('.app'));
      if (!appEntry) {
        await execFileAsync('hdiutil', ['detach', mountDir, '-force']).catch(() => {});
        throw new Error('更新パッケージ内に Kiroku.app が見つかりませんでした');
      }
      const sourceApp = path.join(mountDir, appEntry);
      const pid = process.pid;

      const scriptPath = path.join(app.getPath('temp'), `kiroku-apply-${Date.now()}.sh`);
      const scriptBody = `#!/bin/sh
while kill -0 ${pid} 2>/dev/null; do
  sleep 0.2
done
rm -rf "${targetApp}"
ditto "${sourceApp}" "${targetApp}"
xattr -cr "${targetApp}" 2>/dev/null || true
hdiutil detach "${mountDir}" -force >/dev/null 2>&1 || true
rmdir "${mountDir}" 2>/dev/null || true
open "${targetApp}"
rm -f "${scriptPath}"
`;
      fs.writeFileSync(scriptPath, scriptBody, { mode: 0o755 });

      onProgress?.({
        percent: 100,
        receivedBytes: 0,
        totalBytes: 0,
        stage: '更新完了！Kiroku を自動再起動しています...',
        status: 'completed',
        message: '自動再起動しています...',
      });

      const child = spawn('/bin/sh', [scriptPath], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();

      setTimeout(() => {
        app.exit(0);
      }, 450);

      return {
        ok: true,
        autoRestarting: true,
        message: '更新を適用して Kiroku を自動再起動します。',
      };
    }
  }

  // 開発モード起動時やフォールバック時は直接開く
  const errMsg = await shell.openPath(filePath);
  if (errMsg) {
    throw new Error(`更新ファイルを開けませんでした: ${errMsg}`);
  }
  return {
    ok: true,
    autoRestarting: false,
    message: '更新ファイルを開きました。画面の案内に沿って完了してください。',
  };
}

export async function downloadAndInstallConohaUpdate(
  downloadUrl: string,
  fileName: string,
  onProgress?: (p: UpdateDownloadProgress) => void
): Promise<{ savedPath: string; fileName: string; autoRestarting: boolean; message: string }> {
  const dl = await downloadConohaUpdate(downloadUrl, fileName, onProgress);
  const applied = await applyUpdateAndRelaunch(dl.savedPath, onProgress);
  return {
    savedPath: dl.savedPath,
    fileName: dl.fileName,
    autoRestarting: applied.autoRestarting,
    message: applied.message,
  };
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
      if (!info.hasUpdate || !info.downloadUrl) {
        return { ok: true };
      }
      downloadUrl = info.downloadUrl;
      fileName = fileName || info.fileName;
    } else if (!fileName) {
      try {
        fileName = path.basename(new URL(downloadUrl).pathname) || (process.platform === 'win32' ? 'Kiroku-Setup.exe' : 'Kiroku-update.dmg');
      } catch {
        fileName = process.platform === 'win32' ? 'Kiroku-Setup.exe' : 'Kiroku-update.dmg';
      }
    }

    const res = await downloadAndInstallConohaUpdate(downloadUrl, fileName, onProgress);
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
