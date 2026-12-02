"use client";

import { useEffect } from "react";

/**
 * Exact A4 sheet for printing / "Save as PDF", shared by quotations and invoices.
 * - @page margin 0 → the browser has no room for its own header/footer (date, title, URL, page no.)
 * - the white margin is inside the sheet (14 mm), identical on every printer
 * - when opened in a hidden iframe (?embed=1, see printInPlace) it tells the parent it's ready;
 *   opened directly, it prints straight away
 */
export default function PrintSheet({ ready, title, embedded, children }: { ready: boolean; title: string; embedded: boolean; children: React.ReactNode }) {
  useEffect(() => {
    if (!ready) return;
    document.title = title;
    let cancelled = false;
    const imgs = Array.from(document.images);
    Promise.all(imgs.map((img) => (img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = () => r(null); })))).then(() => {
      if (cancelled) return;
      if (embedded) window.parent.postMessage({ type: "kg-print-ready", title }, window.location.origin);
      else window.print();
    });
    return () => {
      cancelled = true;
    };
  }, [ready, title, embedded]);

  return (
    <>
      <div className="kg-sheet">{children}</div>
      <style>{`
        @page { size: A4 portrait; margin: 0; }
        html, body { background: #fff !important; margin: 0; }
        .noise::before, .noise::after { display: none !important; }
        .kg-sheet { width: 210mm; box-sizing: border-box; padding: 14mm 15mm; margin: 0 auto; background: #fff; }
        .kg-sheet article { padding: 0 !important; font-size: 10.5pt; }
        .kg-sheet tr, .kg-sheet footer, .kg-sheet .kg-keep { break-inside: avoid; page-break-inside: avoid; }
        .kg-sheet thead { display: table-header-group; }
        @media screen {
          html, body { background: #e2e8f0 !important; }
          .kg-sheet { min-height: 297mm; margin: 16px auto; box-shadow: 0 4px 24px rgba(15, 23, 42, 0.15); }
        }
        @media print {
          * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .kg-sheet { margin: 0; box-shadow: none; }
        }
      `}</style>
    </>
  );
}
