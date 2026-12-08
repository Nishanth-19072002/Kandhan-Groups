"use client";

import { useCallback, useEffect, useState } from "react";
import type { QuoteBank, QuoteClient, QuoteCompany, QuoteLine, QuoteTotals } from "@/components/admin/quotes/QuoteDocument";

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface LoadedSalesOrder {
  id: string;
  orderNumber: string;
  confirmedOn: string;
  orderConfirmedAt: string | null;
  clientPoReference: string | null;
  quotationId: string;
  quoteNumber: string;
  quoteRevision: number;
  enquiryId: string | null;
  client: QuoteClient;
  company: QuoteCompany | null;
  bank: QuoteBank | null;
  lines: QuoteLine[];
  totals: QuoteTotals;
  terms: string | null;
  attachments: any[];
}

/** A sales order = the confirmed quotation version (same lines & totals) under its own SO number. */
export function useSalesOrder(id: string) {
  const [data, setData] = useState<LoadedSalesOrder | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const r = await fetch(`/api/admin/orders/${id}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Could not load sales order");
      const o = d.order;
      setData({
        id: o.id,
        orderNumber: o.orderNumber,
        confirmedOn: o.confirmedOn,
        orderConfirmedAt: o.orderConfirmedAt || null,
        clientPoReference: o.clientPoReference,
        quotationId: o.quotationId,
        quoteNumber: o.quoteNumber,
        quoteRevision: o.quoteRevision ?? 0,
        enquiryId: o.enquiryId,
        client: {
          clientName: o.clientName,
          clientCode: o.clientCode,
          companyName: o.companyName,
          clientPhone: o.clientPhone,
          clientEmail: o.clientEmail,
          gstin: o.gstin,
          billingAddress: o.billingAddress,
          siteAddress: o.siteAddress,
        },
        company: d.company || null,
        bank: d.bankAccount || null,
        lines: (d.items || []).map((it: any) => ({ description: it.description, unit: it.unit, quantity: it.quantity, unitRate: it.unitRate, amount: it.amount, hsnSacCode: it.hsnSacCode })),
        totals: {
          subtotal: o.subtotal || 0,
          discountAmount: o.discountAmount || 0,
          discountPercent: o.discountPercent || 0,
          gstRate: o.gstRate ?? 18,
          cgstAmount: o.cgstAmount || 0,
          sgstAmount: o.sgstAmount || 0,
          igstAmount: o.igstAmount || 0,
          grandTotal: o.grandTotal || 0,
        },
        terms: o.terms || null,
        attachments: d.attachments || [],
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  return { data, error, reload: load };
}
