"use client";

import { useEffect } from "react";

/** Opens an uploaded file (PDF / image) on top of the current page — no new tab. */
export default function FileViewer({ file, onClose }: { file: { fileName: string; fileUrl: string; mimeType?: string | null } | null; onClose: () => void }) {
  useEffect(() => {
    if (!file) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [file, onClose]);

  if (!file) return null;
  const mime = file.mimeType || "";
  const isImage = mime.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(file.fileName);
  const isPdf = mime === "application/pdf" || /\.pdf$/i.test(file.fileName);

  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-slate-950/80" onClick={onClose}>
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-slate-900 text-white" onClick={(e) => e.stopPropagation()}>
        <div className="text-sm font-semibold truncate">{file.fileName}</div>
        <div className="flex gap-2 shrink-0">
          <a href={`${file.fileUrl}?download=1`} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-semibold">
            Download
          </a>
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-bold">
            Close
          </button>
        </div>
      </div>
      <div className="flex-1 min-h-0 p-3 flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
        {isImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={file.fileUrl} alt={file.fileName} className="max-w-full max-h-full object-contain bg-white rounded-lg" />
        ) : isPdf ? (
          <iframe src={file.fileUrl} title={file.fileName} className="w-full h-full bg-white rounded-lg" />
        ) : (
          <div className="bg-white rounded-xl p-6 text-center text-sm text-slate-700">
            This file type can&apos;t be shown here.
            <div className="mt-3">
              <a href={`${file.fileUrl}?download=1`} className="px-4 py-2 rounded-lg bg-amber-500 text-slate-950 font-bold">
                Download
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
