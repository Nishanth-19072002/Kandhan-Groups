"use client";

import { useMemo, useRef, useState } from "react";

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase().slice(0, 60);

/**
 * Tags as chips: type to search the tags already used, pick one, or add a new one on the spot.
 * Enter or comma adds; × or Backspace (on an empty box) removes.
 */
export default function TagInput({ value, onChange, suggestions, placeholder = "Type: paint, mason, jcb…" }: { value: string[]; onChange: (tags: string[]) => void; suggestions: { name: string; count: number }[]; placeholder?: string }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const q = norm(text);

  const matches = useMemo(() => {
    const taken = new Set(value);
    const list = suggestions.filter((s) => !taken.has(s.name) && (!q || s.name.includes(q)));
    list.sort((a, b) => Number(b.name.startsWith(q)) - Number(a.name.startsWith(q)) || b.count - a.count);
    return list.slice(0, 8);
  }, [suggestions, value, q]);
  const canCreate = !!q && !value.includes(q) && !suggestions.some((s) => s.name === q);
  const rows = matches.length + (canCreate ? 1 : 0);

  const add = (name: string) => {
    const n = norm(name);
    if (n && !value.includes(n)) onChange([...value, n]);
    setText("");
    setActive(0);
    inputRef.current?.focus();
  };
  const pick = (i: number) => (i < matches.length ? add(matches[i].name) : canCreate && add(q));

  return (
    <div className="relative">
      <div className="flex flex-wrap items-center gap-1.5 w-full px-2 py-1.5 bg-white border border-slate-300 rounded-xl focus-within:border-amber-500 focus-within:ring-1 focus-within:ring-amber-500" onClick={() => inputRef.current?.focus()}>
        {value.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900">
            {t}
            <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((x) => x !== t))} className="w-5 h-5 rounded-full text-amber-700 hover:bg-amber-200 leading-none">
              ×
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          value={text}
          placeholder={value.length ? "Add more…" : placeholder}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onChange={(e) => {
            const v = e.target.value;
            if (v.includes(",")) {
              v.split(",").slice(0, -1).forEach((p) => p.trim() && add(p));
              setText(v.split(",").at(-1) || "");
            } else setText(v);
            setOpen(true);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (rows) pick(active);
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(rows - 1, a + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === "Backspace" && !text && value.length) {
              onChange(value.slice(0, -1));
            } else if (e.key === "Escape") setOpen(false);
          }}
          className="flex-1 min-w-[8rem] px-1 py-1 text-sm text-slate-900 bg-transparent focus:outline-none"
        />
      </div>
      {open && rows > 0 && (
        <ul className="absolute z-[90] mt-1 w-full max-h-64 overflow-auto bg-white border border-slate-200 rounded-xl shadow-xl py-1 text-sm">
          {matches.map((s, i) => (
            <li
              key={s.name}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(i);
              }}
              onMouseEnter={() => setActive(i)}
              className={`px-3 py-1.5 cursor-pointer flex justify-between ${i === active ? "bg-amber-50" : ""}`}
            >
              <span>{s.name}</span>
              {s.count > 0 && <span className="text-[11px] text-slate-400">{s.count}</span>}
            </li>
          ))}
          {canCreate && (
            <li
              onMouseDown={(e) => {
                e.preventDefault();
                pick(matches.length);
              }}
              onMouseEnter={() => setActive(matches.length)}
              className={`px-3 py-2 cursor-pointer border-t border-slate-100 font-bold text-amber-800 ${active === matches.length ? "bg-amber-50" : ""}`}
            >
              Add new tag “{q}”
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
