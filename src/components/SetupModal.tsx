import React from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Loader2, Sparkles, CheckCircle2, AlertCircle } from 'lucide-react';
import { DownloadProgress } from '../types';

interface Props {
  open: boolean;
  downloading: boolean;
  progress: DownloadProgress | null;
  error: string | null;
  onStartDownload: () => void;
  onDismiss: () => void;
}

export const SetupModal: React.FC<Props> = ({
  open,
  downloading,
  progress,
  error,
  onStartDownload,
  onDismiss,
}) => {
  const { t } = useTranslation();
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-6">
      <div className="w-full max-w-lg rounded-2xl border border-white/12 bg-[#16171c]/95 p-7 shadow-2xl">
        <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs tracking-wider text-zinc-300">
          <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
          <span>{t('setupBadge')}</span>
        </div>

        <h2 className="mt-4 text-xl font-semibold tracking-tight text-white">
          {t('setupTitle')}
        </h2>
        <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">
          {t('setupDesc')}
        </p>

        <div className="mt-5 space-y-2 rounded-xl border border-white/8 bg-black/30 p-4 text-xs text-zinc-300">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <span>{t('setupSize')}</span>
          </div>
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <span>{t('setupLicense')}</span>
          </div>
        </div>

        {downloading && progress && (
          <div className="mt-5">
            <div className="flex items-center justify-between text-xs text-zinc-300 mb-2">
              <span className="flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: 'var(--accent)' }} />
                {progress.message}
              </span>
              <span className="font-mono">{progress.percent}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${progress.percent}%`,
                  backgroundColor: 'var(--accent)',
                }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            disabled={downloading}
            onClick={onStartDownload}
            className="flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold text-zinc-950 transition hover:brightness-110 disabled:opacity-50 cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            {downloading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            <span>{t('setupButton')}</span>
          </button>

          {!downloading && (
            <button
              onClick={onDismiss}
              className="w-full rounded-xl py-2.5 text-xs text-zinc-400 transition hover:bg-white/5 hover:text-zinc-200 cursor-pointer"
            >
              {t('setupLater')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
