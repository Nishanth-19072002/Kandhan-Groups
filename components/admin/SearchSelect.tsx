"use client";

import { useEffect, useMemo, useRef, useState } from "react";

export interface SearchOption {
  value: string;
  label: string;
  /** Smaller second line (phone, company, amount…) */
  sub?: string | null;
  /** Extra words that should match the search but are not shown */
  keywords?: string | null;
}

/**
 * A dropdown you can type into. Matches every typed word against the label, second line and keywords.
 * With `onAddNew`, the list ends with "Add new …" so a missing record can be created without leaving the form.
 */
export default function SearchSelect({
  options,
  value,
  onChange,
  placeholder = "Search…",
  addNewLabel = "Add new",
  onAddNew,
  disabled,
  className = "",
}: {
  options: SearchOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  addNewLabel?: string;
  onAddNew?: (typed: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const selected = options.find((o) => o.value === value) || null;

  const matches = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const list = words.length
      ? options.filter((o) => {
          const hay = `${o.label} ${o.sub || ""} ${o.keywords || ""}`.toLowerCase();
          return words.every((w) => hay.includes(w));
        })
      : options;
    return list.slice(0, 60);
  }, [options, q]);
  const rows = matches.length + (onAddNew ? 1 : 0);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function pick(i: number) {
    if (i < matches.length) {
      onChange(matches[i].value);
      setOpen(false);
      setQ("");
    } else if (onAddNew) {
      setOpen(false);
      onAddNew(q.trim());
      setQ("");
    }
  }

  return (
    <div ref={box} className={`relative ${className}`}>
      <input
        type="text"
        disabled={disabled}
        value={open ? q : selected ? selected.label : ""}
        placeholder={selected && open ? selected.label : placeholder}
        onFocus={() => {
          setOpen(true);
          setQ("");
          setActive(0);
        }}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(rows - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === "Enter" && open) {
            e.preventDefault();
            if (rows) pick(active);
          } else if (e.key === "Escape" || e.key === "Tab") {
            setOpen(false);
          }
        }}
        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 disabled:bg-slate-50"
      />
      {!open && selected?.sub && <div className="mt-0.5 text-[11px] text-slate-500 truncate">{selected.sub}</div>}
      {open && (
        <ul ref={listRef} className="absolute z-[70] mt-1 w-full max-h-72 overflow-auto bg-white border border-slate-200 rounded-xl shadow-xl py-1 text-sm">
          {matches.map((o, i) => (
            <li
              key={o.value}
              data-i={i}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(i);
              }}
              onMouseEnter={() => setActive(i)}
              className={`px-3 py-1.5 cursor-pointer ${i === active ? "bg-amber-50" : ""} ${o.value === value ? "font-bold" : ""}`}
            >
              <div className="text-slate-900 truncate">{o.label}</div>
              {o.sub && <div className="text-[11px] text-slate-500 truncate">{o.sub}</div>}
            </li>
          ))}
          {!matches.length && <li className="px-3 py-2 text-slate-400">Nothing matches “{q}”</li>}
          {onAddNew && (
            <li
              data-i={matches.length}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(matches.length);
              }}
              onMouseEnter={() => setActive(matches.length)}
              className={`px-3 py-2 cursor-pointer border-t border-slate-100 font-bold text-amber-800 ${active === matches.length ? "bg-amber-50" : ""}`}
            >
              {addNewLabel}
              {q.trim() ? ` “${q.trim()}”` : ""}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
