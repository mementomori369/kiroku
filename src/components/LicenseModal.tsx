import React from 'react';
import { ShieldCheck, X } from 'lucide-react';

interface Props {
  open: boolean;
  onClose: () => void;
}

export const LicenseModal: React.FC<Props> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-6">
      <div className="w-full max-w-lg rounded-2xl border border-white/12 bg-[#16171d]/95 p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-white">
            <ShieldCheck className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <span>オープンソースライセンス / Open Source Licenses</span>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 max-h-80 space-y-3 overflow-y-auto pr-1 text-xs text-zinc-300">
          <div className="rounded-xl border border-white/8 bg-black/30 p-3.5">
            <p className="font-semibold text-white">Real-ESRGAN (Models)</p>
            <p className="mt-1 text-[11px] text-zinc-400">
              BSD 3-Clause License — Copyright (c) 2021, Xintao Wang.
            </p>
          </div>
          <div className="rounded-xl border border-white/8 bg-black/30 p-3.5">
            <p className="font-semibold text-white">realesrgan-ncnn-vulkan & ncnn</p>
            <p className="mt-1 text-[11px] text-zinc-400">
              MIT License / BSD 3-Clause License — Tencent / nihui / Xintao Wang.
            </p>
          </div>
          <div className="rounded-xl border border-white/8 bg-black/30 p-3.5">
            <p className="font-semibold text-white">DDColor & ONNX Runtime</p>
            <p className="mt-1 text-[11px] text-zinc-400">
              Apache 2.0 License (DDColor / Alibaba DAMO Academy) & MIT License (ONNX Runtime / Microsoft).
            </p>
          </div>
          <div className="rounded-xl border border-white/8 bg-black/30 p-3.5">
            <p className="font-semibold text-white">Electron, React, Tailwind CSS, Lucide, i18next</p>
            <p className="mt-1 text-[11px] text-zinc-400">
              MIT / ISC License — 商用利用・再配布許諾済のオープンソースソフトウェアを使用しています。
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
