"use client";

import { use } from "react";
import BillEditor from "@/components/admin/purchases/BillEditor";

export default function EditBillPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <BillEditor billId={id} />;
}
