"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface RowMenuItem {
  label: string;
  onClick?: () => void;
  href?: string;
  /** Red text, for delete/cancel. */
  danger?: boolean;
  /** Not shown at all (e.g. no permission / not applicable). */
  hidden?: boolean;
  disabled?: boolean;
  /** Draw a divider above this item. */
  separator?: boolean;
}

/**
 * The "⋮" actions menu used on every list row: plain words, no icons,
 * so staff never have to guess what a symbol means.
 */
export default function RowMenu({ items, label = "Actions" }: { items: RowMenuItem[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; up: boolean }>({ top: 0, left: 0, up: false });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const visible = items.filter((i) => !i.hidden);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const menuH = Math.min(visible.length * 36 + 12, 360);
    const up = r.bottom + menuH > window.innerHeight - 8 && r.top > menuH;
    setPos({ top: up ? r.top - menuH - 4 : r.bottom + 4, left: Math.max(8, Math.min(r.right - 208, window.innerWidth - 216)), up });
  }, [open, visible.length]);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.type === "keydown" && (e as KeyboardEvent).key !== "Escape") return;
      if (e.type === "mousedown" && (menuRef.current?.contains(e.target as Node) || btnRef.current?.contains(e.target as Node))) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  if (!visible.length) return null;

  const itemClass = (i: RowMenuItem) =>
    `block w-full text-left px-3.5 py-2 text-[13px] font-medium transition ${
      i.disabled
        ? "text-slate-300 cursor-not-allowed"
        : i.danger
          ? "text-rose-600 hover:bg-rose-50"
          : "text-slate-800 hover:bg-amber-50 hover:text-amber-900"
    } ${i.separator ? "border-t border-slate-100 mt-1 pt-2" : ""}`;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        suppressHydrationWarning
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex items-center justify-center w-9 h-9 rounded-lg border text-lg font-black leading-none transition ${
          open ? "bg-amber-50 border-amber-300 text-amber-900" : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
        }`}
      >
        ⋮
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ position: "fixed", top: pos.top, left: pos.left, width: 208 }}
            className="z-[100] max-h-[360px] overflow-y-auto rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl"
          >
            {visible.map((i) =>
              i.href && !i.disabled ? (
                <Link key={i.label} href={i.href} role="menuitem" className={itemClass(i)} onClick={() => setOpen(false)}>
                  {i.label}
                </Link>
              ) : (
                <button
                  key={i.label}
                  type="button"
                  role="menuitem"
                  disabled={i.disabled}
                  className={itemClass(i)}
                  onClick={() => {
                    setOpen(false);
                    i.onClick?.();
                  }}
                >
                  {i.label}
                </button>
              )
            )}
          </div>,
          document.body
        )}
    </>
  );
}
