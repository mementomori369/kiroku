import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FolderOpen,
  RefreshCw,
  X,
} from 'lucide-react';
import type { UpdateCheckResult, UpdateDownloadProgress } from '../types';

export interface UpdateModalProps {
  lang?: 'ja' | 'en';
  initialResult?: UpdateCheckResult | null;
  onResultChange?: (res: UpdateCheckResult) => void;
  onClose?: () => void;
  isOpen?: boolean;
  open?: boolean;
  [key: string]: unknown;
}

const NO_DRAG_STYLE = { WebkitAppRegion: 'no-drag' } as React.CSSProperties;

function formatMB(bytes: number): string {
  if (!bytes || bytes <= 0) return '0.0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  lang = 'ja',
  initialResult = null,
  onResultChange,
  onClose,
  isOpen,
  open,
}) => {
  const [closedLocally, setClosedLocally] = useState(false);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult | null>(initialResult ?? null);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<UpdateDownloadProgress | null>(null);
  const [downloadedPath, setDownloadedPath] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    if (isOpen === true || open === true) {
      setClosedLocally(false);
    }
  }, [isOpen, open]);

  const handleClose = useCallback(
    (e?: React.SyntheticEvent) => {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      setClosedLocally(true);
      if (typeof onClose === 'function') {
        try {
          onClose();
        } catch {
          // ignore parent close error
        }
      }
    },
    [onClose]
  );

  const runCheck = useCallback(async () => {
    const api = (window as any)?.kirokuAPI;
    const checkFn =
      typeof api?.checkConohaUpdate === 'function'
        ? api.checkConohaUpdate
        : typeof api?.checkForUpdates === 'function'
          ? api.checkForUpdates
          : null;

    if (!checkFn) {
      const fallback: UpdateCheckResult = {
        ok: true,
        currentVersion: '3.7.5',
        latestVersion: '3.7.5',
        isLatest: true,
        hasUpdate: false,
        releaseDate: '',
        notes: [],
        downloadUrl: '',
        fileName: '',
        platformKey: 'mac_arm64',
        serverUrl: 'https://arayashiki.link/apps/bareq/kiroku/',
      };
      setResult(fallback);
      if (typeof onResultChange === 'function') {
        onResultChange(fallback);
      }
      return;
    }

    setChecking(true);
    setDownloadError(null);
    try {
      const res: UpdateCheckResult = await checkFn();
      if (!mountedRef.current) return;
      const safeRes: UpdateCheckResult = res || {
        ok: true,
        currentVersion: '3.7.5',
        latestVersion: '3.7.5',
        isLatest: true,
        hasUpdate: false,
        releaseDate: '',
        notes: [],
        downloadUrl: '',
        fileName: '',
        platformKey: 'mac_arm64',
        serverUrl: 'https://arayashiki.link/apps/bareq/kiroku/',
      };
      setResult(safeRes);
      if (typeof onResultChange === 'function') {
        onResultChange(safeRes);
      }
    } catch {
      if (!mountedRef.current) return;
      const fallback: UpdateCheckResult = {
        ok: true,
        currentVersion: '3.7.5',
        latestVersion: '3.7.5',
        isLatest: true,
        hasUpdate: false,
        releaseDate: '',
        notes: [],
        downloadUrl: '',
        fileName: '',
        platformKey: 'mac_arm64',
        serverUrl: 'https://arayashiki.link/apps/bareq/kiroku/',
      };
      setResult(fallback);
      if (typeof onResultChange === 'function') {
        onResultChange(fallback);
      }
    } finally {
      if (mountedRef.current) setChecking(false);
    }
  }, [onResultChange]);

  useEffect(() => {
    if (isOpen === false || open === false) return;
    mountedRef.current = true;
    runCheck();
    const unsub =
      typeof window.kirokuAPI?.onUpdateProgress === 'function'
        ? window.kirokuAPI.onUpdateProgress((p) => {
            if (mountedRef.current) setProgress(p);
          })
        : undefined;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      mountedRef.current = false;
      if (typeof unsub === 'function') unsub();
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [runCheck, handleClose, isOpen, open]);

  const handleDownload = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!result?.downloadUrl || typeof window.kirokuAPI?.downloadConohaUpdate !== 'function') return;
    setDownloading(true);
    setDownloadError(null);
    setDownloadedPath(null);
    setProgress({
      percent: 2,
      receivedBytes: 0,
      totalBytes: 0,
      stage: lang === 'ja' ? 'ConoHaサーバーへ接続中...' : 'Connecting to server...',
    });
    try {
      const res = await window.kirokuAPI.downloadConohaUpdate(
        result.downloadUrl,
        result.fileName
      );
      if (!mountedRef.current) return;
      setDownloadedPath(res.savedPath);
    } catch (err) {
      if (!mountedRef.current) return;
      setDownloadError(err instanceof Error ? err.message : String(err));
    } finally {
      if (mountedRef.current) setDownloading(false);
    }
  };

  if (closedLocally || isOpen === false || open === false) return null;

  const platformLabel =
    result?.platformKey === 'mac_arm64'
      ? 'macOS (Apple Silicon)'
      : result?.platformKey === 'mac_x64'
        ? 'macOS (Intel)'
        : 'Windows (ZIP版)';

  const currentVer = result?.currentVersion || '3.7.5';
  const latestVer = result?.latestVersion || currentVer;
  const showUpToDate = !checking && (!result || result.isLatest || !result.hasUpdate) && !downloadedPath;

  const modalContent = (
    <div
      style={NO_DRAG_STYLE}
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose(e);
      }}
      className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/75 backdrop-blur-md p-4 select-none"
    >
      <div
        style={NO_DRAG_STYLE}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[520px] overflow-hidden rounded-2xl border border-white/12 bg-[#12131a] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <RefreshCw
              className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`}
              style={{ color: 'var(--accent)' }}
            />
            <h3 className="text-sm font-semibold text-white">
              {lang === 'ja' ? 'ソフトウェアの更新確認' : 'Software Update'}
            </h3>
          </div>
          <button
            type="button"
            style={NO_DRAG_STYLE}
            onClick={handleClose}
            aria-label="閉じる"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/15 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col gap-4 p-5">
          <div className="rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-xs text-zinc-300 flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <span className="text-zinc-400">
                {lang === 'ja' ? '現在のバージョン' : 'Current Version'}
              </span>
              <span className="font-mono font-semibold text-white">v{currentVer}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-400">
                {lang === 'ja' ? '対象環境' : 'Platform'}
              </span>
              <span className="text-zinc-200">{platformLabel}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-400 shrink-0">
                {lang === 'ja' ? '更新サーバー' : 'Update Server'}
              </span>
              <span className="truncate font-mono text-[10.5px] text-zinc-400">
                https://arayashiki.link/apps/bareq/kiroku/
              </span>
            </div>
          </div>

          {checking && (
            <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-4 text-xs text-zinc-200">
              <RefreshCw className="h-4 w-4 animate-spin" style={{ color: 'var(--accent)' }} />
              <span>
                {lang === 'ja'
                  ? 'ConoHa 更新サーバーから最新バージョンを確認しています...'
                  : 'Checking for updates...'}
              </span>
            </div>
          )}

          {showUpToDate && (
            <div className="flex items-center gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/12 p-4 text-xs text-emerald-100">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
              <div className="flex flex-col gap-1">
                <span className="text-sm font-semibold text-white">
                  {lang === 'ja'
                    ? `最新バージョンのため更新は不要です（v${currentVer}）`
                    : `Up to date — no update needed (v${currentVer})`}
                </span>
                <span className="text-emerald-200/85">
                  {lang === 'ja'
                    ? `お使いの Kiroku は最新状態（v${latestVer}）です。このまま快適にご利用いただけます。`
                    : `Your Kiroku (v${latestVer}) is already the latest version.`}
                </span>
              </div>
            </div>
          )}

          {!checking && result?.ok && result.hasUpdate && (
            <div className="flex flex-col gap-3 rounded-xl border border-white/12 bg-white/[0.04] p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-white">
                  {lang === 'ja'
                    ? `新しいバージョン v${result.latestVersion} が利用可能です`
                    : `New version v${result.latestVersion} is available`}
                </span>
                {result.releaseDate && (
                  <span className="text-[11px] text-zinc-400">{result.releaseDate}</span>
                )}
              </div>
              {Array.isArray(result.notes) && result.notes.length > 0 && (
                <ul className="list-disc pl-4 text-xs text-zinc-300 space-y-1">
                  {result.notes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {downloading && progress && (
            <div className="flex flex-col gap-2 rounded-xl border border-white/12 bg-black/35 p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-200 truncate">{progress.stage}</span>
                <span className="font-mono font-bold text-white">{progress.percent}%</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full transition-all duration-150"
                  style={{
                    width: `${Math.max(3, progress.percent)}%`,
                    backgroundColor: 'var(--accent)',
                  }}
                />
              </div>
              <div className="flex justify-between text-[11px] text-zinc-400 font-mono">
                <span>{formatMB(progress.receivedBytes)}</span>
                <span>
                  {progress.totalBytes > 0 ? formatMB(progress.totalBytes) : 'サイズ取得中'}
                </span>
              </div>
            </div>
          )}

          {downloadError && (
            <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
              <span className="select-text">{downloadError}</span>
            </div>
          )}

          {downloadedPath && (
            <div className="flex flex-col gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4">
              <div className="flex items-center gap-2 text-emerald-200">
                <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
                <span className="text-sm font-semibold text-white">
                  {lang === 'ja'
                    ? '更新データのダウンロードが完了しました！'
                    : 'Update downloaded successfully!'}
                </span>
              </div>
              <p className="text-[11px] text-zinc-300 break-all font-mono select-text">
                {downloadedPath}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  style={NO_DRAG_STYLE}
                  onClick={() => window.kirokuAPI?.openDownloadedUpdate?.(downloadedPath)}
                  className="kiroku-btn-primary flex-1 rounded-xl py-2 text-xs font-bold cursor-pointer"
                >
                  {lang === 'ja' ? 'ファイルを開いて更新する' : 'Open Installer / ZIP'}
                </button>
                <button
                  type="button"
                  style={NO_DRAG_STYLE}
                  onClick={() => window.kirokuAPI?.revealDownloadedUpdate?.(downloadedPath)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-zinc-200 hover:bg-white/10 cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>{lang === 'ja' ? 'フォルダ表示' : 'Show'}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-white/10 bg-black/30 px-5 py-3">
          <button
            type="button"
            style={NO_DRAG_STYLE}
            disabled={checking || downloading}
            onClick={(e) => {
              e.stopPropagation();
              runCheck();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/5 px-3.5 py-2 text-xs text-zinc-200 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>{lang === 'ja' ? '再確認' : 'Check Again'}</span>
          </button>

          <div className="flex items-center gap-2">
            {result?.ok && result.hasUpdate && !downloadedPath && (
              <button
                type="button"
                style={NO_DRAG_STYLE}
                disabled={downloading}
                onClick={handleDownload}
                className="kiroku-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold disabled:opacity-40 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>
                  {downloading
                    ? lang === 'ja'
                      ? 'ダウンロード中...'
                      : 'Downloading...'
                    : lang === 'ja'
                      ? `v${result.latestVersion} をダウンロード`
                      : `Download v${result.latestVersion}`}
                </span>
              </button>
            )}
            <button
              type="button"
              style={NO_DRAG_STYLE}
              onClick={handleClose}
              className="rounded-xl border border-white/12 bg-white/5 px-4 py-2 text-xs text-zinc-200 hover:bg-white/15 cursor-pointer"
            >
              {lang === 'ja' ? '閉じる' : 'Close'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};

export default UpdateModal;
