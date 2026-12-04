"use client";

import { use } from "react";
import POEditor from "@/components/admin/purchases/POEditor";

export default function EditPOPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <POEditor poId={id} />;
}
