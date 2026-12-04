"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import POEditor from "@/components/admin/purchases/POEditor";

function NewPO() {
  return <POEditor presetSite={useSearchParams().get("site")} />;
}

export default function NewPOPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-slate-500">Loading…</div>}>
      <NewPO />
    </Suspense>
  );
}
