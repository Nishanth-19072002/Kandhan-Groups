"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Download,
  FileText,
  ImageIcon,
  Loader2,
  Paperclip,
} from "lucide-react";
import {
  KIND_LABELS,
  formatBytes,
  uploadAttachment,
  type AttachmentItem,
  type AttachmentKind,
  type EntityType,
} from "@/lib/client/uploadAttachment";

interface Props {
  entityType: EntityType;
  entityId: string;
  /** Kinds offered in the picker; first one is the default. */
  kinds?: AttachmentKind[];
  /** Pre-loaded list (skips the initial fetch). */
  initial?: AttachmentItem[];
  compact?: boolean;
  onChange?: (items: AttachmentItem[]) => void;
}

/** Upload, view and remove the files attached to one document. Used on every module. */
export default function AttachmentsPanel({ entityType, entityId, kinds = ["OTHER"], initial, compact, onChange }: Props) {
  const [items, setItems] = useState<AttachmentItem[]>(initial || []);
  const [loading, setLoading] = useState(!initial);
  const [kind, setKind] = useState<AttachmentKind>(kinds[0]);
  const [busy, setBusy] = useState<{ name: string; pct: number }[]>([]);
  const [error, setError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);

  const update = useCallback(
    (next: AttachmentItem[]) => {
      setItems(next);
      onChange?.(next);
    },
    [onChange]
  );

  useEffect(() => {
    if (initial) return;
    let alive = true;
    setLoading(true);
    fetch(`/api/admin/attachments?entityType=${entityType}&entityId=${encodeURIComponent(entityId)}`)
      .then((r) => r.json())
      .then((d) => alive && d.attachments && setItems(d.attachments))
      .catch(() => alive && setError("Could not load files"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [entityType, entityId, initial]);

  async function handleFiles(list: FileList | File[] | null) {
    if (!list || !list.length) return;
    setError("");
    const files = Array.from(list);
    setBusy(files.map((f) => ({ name: f.name, pct: 0 })));
    const added: AttachmentItem[] = [];
    for (const [i, f] of files.entries()) {
      try {
        const a = await uploadAttachment(f, { entityType, entityId, kind }, (pct) =>
          setBusy((b) => b.map((x, j) => (j === i ? { ...x, pct } : x)))
        );
        added.push(a);
      } catch (e) {
        setError(`${f.name}: ${e instanceof Error ? e.message : "upload failed"}`);
      }
    }
    setBusy([]);
    if (added.length) update([...added, ...items]);
    if (fileRef.current) fileRef.current.value = "";
    if (camRef.current) camRef.current.value = "";
  }

  async function remove(a: AttachmentItem) {
    if (!confirm(`Remove "${a.fileName}"?`)) return;
    const r = await fetch(`/api/admin/attachments/${a.id}`, { method: "DELETE" });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return setError(d.error || "Could not remove file");
    update(items.filter((x) => x.id !== a.id));
  }

  const isImage = (a: AttachmentItem) => (a.mimeType || "").startsWith("image/");

  return (
    <div className="space-y-3">
      {/* Upload bar */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          handleFiles(e.dataTransfer.files);
        }}
        className={`flex flex-wrap items-center gap-2 p-2.5 rounded-xl border-2 border-dashed transition ${
          dragOver ? "border-amber-500 bg-amber-50" : "border-slate-300 bg-slate-50"
        }`}
      >
        {kinds.length > 1 && (
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as AttachmentKind)}
            className="px-2 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:border-amber-500"
            aria-label="File type"
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={busy.length > 0}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-50"
        >
           Upload {kinds.length === 1 ? KIND_LABELS[kind] : "file"}
        </button>
        <button
          type="button"
          onClick={() => camRef.current?.click()}
          disabled={busy.length > 0}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-semibold disabled:opacity-50 md:hidden"
        >
           Photo
        </button>
        {!compact && <span className="text-[11px] text-slate-500">or drop files here · PDF, images, Office · max 20 MB</span>}
        <input ref={fileRef} type="file" multiple hidden accept="application/pdf,image/*,.doc,.docx,.xls,.xlsx,.dwg" onChange={(e) => handleFiles(e.target.files)} />
        <input ref={camRef} type="file" hidden accept="image/*" capture="environment" onChange={(e) => handleFiles(e.target.files)} />
      </div>

      {busy.map((b) => (
        <div key={b.name} className="flex items-center gap-2 text-xs text-slate-600">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600" />
          <span className="truncate flex-1">{b.name}</span>
          <span className="font-mono">{b.pct}%</span>
        </div>
      ))}
      {error && <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{error}</div>}

      {/* List */}
      {loading ? (
        <div className="text-xs text-slate-400 flex items-center gap-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading files…
        </div>
      ) : items.length === 0 ? (
        <div className="text-xs text-slate-400 flex items-center gap-2">
          <Paperclip className="w-3.5 h-3.5" /> No files yet
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white">
          {items.map((a) => (
            <li key={a.id} className="flex items-center gap-3 px-3 py-2">
              <span className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                {isImage(a) ? <ImageIcon className="w-4 h-4 text-cyan-600" /> : <FileText className="w-4 h-4 text-amber-700" />}
              </span>
              <div className="min-w-0 flex-1">
                <a href={a.fileUrl} target="_blank" rel="noopener" className="block text-xs font-semibold text-slate-900 truncate hover:text-amber-700">
                  {a.fileName}
                </a>
                <div className="text-[10px] text-slate-500 flex flex-wrap gap-x-2">
                  <span className="font-bold uppercase tracking-wide text-amber-800">{KIND_LABELS[a.kind] || a.kind}</span>
                  {a.sizeBytes ? <span>{formatBytes(a.sizeBytes)}</span> : null}
                  {a.uploadedByName && <span>by {a.uploadedByName}</span>}
                  {a.createdAt && <span>{new Date(a.createdAt.replace(" ", "T") + (a.createdAt.includes("Z") ? "" : "Z")).toLocaleDateString("en-IN")}</span>}
                </div>
              </div>
              <a href={a.fileUrl} target="_blank" rel="noopener" title="Open" className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
              Open</a>
              <a href={`${a.fileUrl}?download=1`} title="Download" className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
              Download</a>
              <button type="button" onClick={() => remove(a)} title="Remove" className="p-1.5 rounded-lg hover:bg-rose-50 text-slate-400 hover:text-rose-600">
              Delete</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
