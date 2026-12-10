import React from 'react';
import {
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { UpdateCheckResult, UpdateDownloadProgress } from '../types';

interface Props {
  open: boolean;
  checking: boolean;
  result: UpdateCheckResult | null;
  downloading: boolean;
  progress: UpdateDownloadProgress | null;
  downloadedPath: string | null;
  error: string | null;
  onCheckAgain: () => void;
  onStartDownload: () => void;
  onClose: () => void;
}

export const UpdateModal: React.FC<Props> = ({
  open,
  checking,
  result,
  downloading,
  progress,
  downloadedPath,
  error,
  onCheckAgain,
  onStartDownload,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-6">
      <div className="w-full max-w-md rounded-2xl border border-white/12 bg-[#16171d]/95 p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-white">
            <ArrowUpCircle className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <span>Kiroku アップデート</span>
          </div>
          {!downloading && (
            <button
              onClick={onClose}
              className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {checking ? (
          <div className="py-10 text-center">
            <Loader2
              className="mx-auto h-8 w-8 animate-spin"
              style={{ color: 'var(--accent)' }}
            />
            <p className="mt-3 text-xs text-zinc-400">最新バージョンを確認中...</p>
          </div>
        ) : result?.status === 'update-available' ? (
          <div className="mt-4">
            <div className="flex items-center justify-between rounded-xl border border-white/10 bg-black/30 px-4 py-3">
              <div>
                <p className="text-[11px] text-zinc-400">新しいバージョンがあります</p>
                <p className="mt-0.5 text-base font-semibold text-white font-mono">
                  v{result.currentVersion} →{' '}
                  <span style={{ color: 'var(--accent)' }}>v{result.latestVersion}</span>
                </p>
              </div>
              <span
                className="rounded-full px-2.5 py-0.5 text-[10px] font-bold text-zinc-950"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                NEW
              </span>
            </div>

            {result.releaseNotes && (
              <div className="mt-3 max-h-40 overflow-y-auto rounded-xl border border-white/8 bg-black/25 p-3 text-xs leading-relaxed text-zinc-300 whitespace-pre-wrap">
                {result.releaseNotes}
              </div>
            )}

            {downloading && (
              <div className="mt-4">
                <div className="flex justify-between text-xs text-zinc-300 mb-1.5">
                  <span className="flex items-center gap-1.5">
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin"
                      style={{ color: 'var(--accent)' }}
                    />
                    ダウンロード中...
                  </span>
                  <span className="font-mono">
                    {progress
                      ? `${progress.percent}% (${progress.downloadedMB} / ${progress.totalMB} MB)`
                      : '0%'}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full transition-all duration-200"
                    style={{
                      width: `${progress?.percent ?? 0}%`,
                      backgroundColor: 'var(--accent)',
                    }}
                  />
                </div>
              </div>
            )}

            {downloadedPath && !downloading && (
              <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                <p className="font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4" />
                  インストーラーを開きました！
                </p>
                <p className="mt-1 text-[11px] text-emerald-200/80">
                  開いたウィンドウから Kiroku を Applications へドラッグして「置き換える」を選ぶと更新完了です。
                </p>
              </div>
            )}

            {error && (
              <p className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-300">
                {error}
              </p>
            )}

            <div className="mt-5 flex flex-col gap-2">
              {result.downloadUrl && !downloadedPath && (
                <button
                  disabled={downloading}
                  onClick={onStartDownload}
                  className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:brightness-110 disabled:opacity-50 cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <Download className="h-4 w-4" />
                  <span>今すぐアップデートをダウンロード</span>
                </button>
              )}

              {result.releasePageUrl && (
                <button
                  onClick={() => window.kirokuAPI.openExternalUrl(result.releasePageUrl!)}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 py-2 text-xs text-zinc-300 hover:bg-white/10 cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>リリースページをブラウザで開く</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-4 text-center py-4">
            <CheckCircle2
              className="mx-auto h-9 w-9"
              style={{ color: 'var(--accent)' }}
            />
            <p className="mt-3 text-sm font-medium text-white">
              {result?.status === 'not-configured'
                ? '更新サーバーはこれから連携できます'
                : result?.status === 'error'
                ? '更新確認に失敗しました'
                : '最新の状態です'}
            </p>
            <p className="mt-1 text-xs text-zinc-400 font-mono">
              現在のバージョン: v{result?.currentVersion || '1.0.0'}
            </p>
            {result?.errorMessage && (
              <p className="mt-2 text-[11px] text-zinc-400">{result.errorMessage}</p>
            )}
            <button
              onClick={onCheckAgain}
              className="mt-5 inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-4 py-2 text-xs text-zinc-200 hover:bg-white/12 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>もう一度確認する</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
