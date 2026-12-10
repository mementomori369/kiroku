import { app, shell } from 'electron';
import fs from 'fs';
import path from 'path';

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

function getConfiguredRepo(): string {
  try {
    const pkgPath = path.join(app.getAppPath(), 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    return typeof pkg.kirokuRepo === 'string' ? pkg.kirokuRepo.trim() : '';
  } catch {
    return '';
  }
}

function parseVersion(v: string): number[] {
  return v
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
}

function isNewerVersion(latest: string, current: string): boolean {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const av = a[i] || 0;
    const bv = b[i] || 0;
    if (av > bv) return true;
    if (av < bv) return false;
  }
  return false;
}

export async function checkForUpdates(): Promise<UpdateCheckResult> {
  const currentVersion = app.getVersion();
  const repo = getConfiguredRepo();

  if (!repo || repo.includes('YOUR_GITHUB_USERNAME')) {
    return {
      status: 'not-configured',
      currentVersion,
      errorMessage: '更新サーバー（GitHubリポジトリ）が未設定です。',
    };
  }

  try {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/releases/latest`,
      {
        headers: {
          'User-Agent': 'Kiroku-Desktop-App',
          Accept: 'application/vnd.github+json',
        },
      }
    );

    if (res.status === 404) {
      return { status: 'up-to-date', currentVersion, latestVersion: currentVersion };
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      tag_name?: string;
      body?: string;
      html_url?: string;
      assets?: { name: string; browser_download_url: string }[];
    };

    const latestVersion = (data.tag_name || '').replace(/^v/i, '');
    if (!latestVersion || !isNewerVersion(latestVersion, currentVersion)) {
      return {
        status: 'up-to-date',
        currentVersion,
        latestVersion: latestVersion || currentVersion,
      };
    }

    const ext = process.platform === 'win32' ? '.exe' : '.dmg';
    const matchedAsset = (data.assets || []).find((a) =>
      a.name.toLowerCase().endsWith(ext)
    );

    return {
      status: 'update-available',
      currentVersion,
      latestVersion,
      releaseNotes: data.body || '',
      downloadUrl: matchedAsset?.browser_download_url,
      assetName: matchedAsset?.name,
      releasePageUrl: data.html_url,
    };
  } catch (err) {
    return {
      status: 'error',
      currentVersion,
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function downloadAndOpenUpdate(
  downloadUrl: string,
  assetName: string,
  onProgress: (p: UpdateDownloadProgress) => void
): Promise<{ filePath: string }> {
  const downloadsDir = app.getPath('downloads');
  const destPath = path.join(downloadsDir, assetName);

  const response = await fetch(downloadUrl, {
    headers: { 'User-Agent': 'Kiroku-Desktop-App' },
  });
  if (!response.ok || !response.body) {
    throw new Error(`ダウンロードに失敗しました (HTTP ${response.status})`);
  }

  const totalBytes = Number(response.headers.get('content-length') || 0);
  const reader = response.body.getReader();
  const fileStream = fs.createWriteStream(destPath);
  let receivedBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        fileStream.write(Buffer.from(value));
        receivedBytes += value.length;
        const percent =
          totalBytes > 0
            ? Math.min(100, Math.round((receivedBytes / totalBytes) * 100))
            : 0;
        onProgress({
          percent,
          downloadedMB: Math.round((receivedBytes / 1024 / 1024) * 10) / 10,
          totalMB: Math.round((totalBytes / 1024 / 1024) * 10) / 10,
        });
      }
    }
  } finally {
    await new Promise<void>((resolve, reject) => {
      fileStream.end(() => resolve());
      fileStream.on('error', reject);
    });
  }

  await shell.openPath(destPath);
  return { filePath: destPath };
}
