"use client";

import { Suspense, use, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import PrintSheet from "@/components/admin/PrintSheet";
import PODocument from "@/components/admin/purchases/PODocument";

/* eslint-disable @typescript-eslint/no-explicit-any */
function PrintPO({ id }: { id: string }) {
  const embedded = useSearchParams().get("embed") === "1";
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch(`/api/admin/purchases/orders/${id}`)
      .then(async (r) => ({ ok: r.ok, j: await r.json() }))
      .then(({ ok, j }) => (ok ? setD(j) : setError(j.error || "Could not load")))
      .catch((e) => setError(e.message));
  }, [id]);
  if (error) return <div className="p-8 text-sm text-rose-700">{error}. Please sign in to the admin first.</div>;
  if (!d) return <div className="p-8 text-sm text-slate-500">Preparing purchase order…</div>;
  return (
    <PrintSheet ready title={d.po.poNumber.replace(/\//g, "-")} embedded={embedded}>
      <PODocument d={d} />
    </PrintSheet>
  );
}

export default function PrintPOPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense fallback={null}>
      <PrintPO id={id} />
    </Suspense>
  );
}
