"use client";

import { useEffect, useRef, useState } from "react";
import { inr } from "@/lib/format";

export interface ItemSuggestion {
  description: string;
  unit: string;
  unitRate: number;
  hsnSacCode: string;
  costRate: number | null;
  gstRate?: number | null;
}

/**
 * Item description box used on quotations and invoices. Type anything (new items are the normal case);
 * if a similar item was used before it is offered underneath, and picking it fills unit, rate and HSN/SAC.
 */
export default function ItemDescription({
  value,
  onChange,
  onPick,
  className,
  placeholder = "e.g. Laying 80mm interlocking paver blocks incl. sand bed",
  source = "sales",
}: {
  value: string;
  onChange: (v: string) => void;
  onPick: (s: ItemSuggestion) => void;
  className: string;
  placeholder?: string;
  /** "purchase" suggests from earlier bills / POs */
  source?: "sales" | "purchase";
}) {
  const [items, setItems] = useState<ItemSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const typed = useRef(false);

  useEffect(() => {
    if (!typed.current) return;
    const q = value.trim();
    if (q.length < 3) return setItems([]);
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/admin/quotations/item-suggestions?q=${encodeURIComponent(q)}${source === "purchase" ? "&src=purchase" : ""}`, { signal: ctrl.signal })
        .then((r) => r.json())
        .then((d) => {
          const list = ((d.items || []) as ItemSuggestion[]).filter((s) => s.description.trim().toLowerCase() !== q.toLowerCase());
          setItems(list);
          setActive(-1);
        })
        .catch(() => {});
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [value, source]);

  const show = open && items.length > 0;
  const pick = (s: ItemSuggestion) => {
    typed.current = false;
    onPick(s);
    setItems([]);
    setOpen(false);
  };

  return (
    <div className="relative">
      <textarea
        value={value}
        rows={2}
        placeholder={placeholder}
        className={className}
        onChange={(e) => {
          typed.current = true;
          setOpen(true);
          onChange(e.target.value);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (!show) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(items.length - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(-1, a - 1));
          } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault();
            pick(items[active]);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      {show && (
        <ul className="absolute z-[60] left-0 right-0 mt-1 max-h-64 overflow-auto bg-white border border-slate-200 rounded-xl shadow-xl py-1 text-sm">
          <li className="px-3 py-1 text-[10px] font-extrabold uppercase tracking-widest text-slate-400">Used before — pick to fill, or keep typing</li>
          {items.map((s, i) => (
            <li
              key={i}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(s);
              }}
              onMouseEnter={() => setActive(i)}
              className={`px-3 py-1.5 cursor-pointer ${i === active ? "bg-amber-50" : ""}`}
            >
              <div className="text-slate-900 line-clamp-2">{s.description}</div>
              <div className="text-[11px] text-slate-500">
                ₹{inr(s.unitRate)}
                {s.unit ? ` / ${s.unit}` : ""}
                {s.hsnSacCode ? ` · HSN/SAC ${s.hsnSacCode}` : ""}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
