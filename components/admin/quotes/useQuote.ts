"use client";

import { useCallback, useEffect, useState } from "react";
import type { QuoteBank, QuoteClient, QuoteCompany, QuoteLine, QuoteTotals } from "./QuoteDocument";

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface LoadedQuote {
  id: string;
  quoteNumber: string;
  currentRevision: number;
  status: string;
  createdAt: string;
  enquiryId: string | null;
  enquiryNumber: string | null;
  orderId: string | null;
  orderNumber: string | null;
  client: QuoteClient;
  company: QuoteCompany | null;
  bank: QuoteBank | null;
  revision: number;
  revisionDate: string | null;
  revisionNote: string | null;
  revisions: { quoteDate: string; revisionNumber: number; grandTotal: number; createdAt: string; negotiationNotes: string | null }[];
  lines: QuoteLine[];
  totals: QuoteTotals;
  scopeOfWork: string | null;
  terms: string | null;
}

/** Loads one quotation (optionally a specific revision) in the shape QuoteDocument needs. */
export function useQuote(id: string, revision?: number | null) {
  const [data, setData] = useState<LoadedQuote | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch(`/api/admin/quotations/${id}${revision !== undefined && revision !== null ? `?revision=${revision}` : ""}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Could not load quotation");
      const q = d.quotation;
      const rev = d.activeRevision || {};
      setData({
        id: q.id,
        quoteNumber: q.quoteNumber,
        currentRevision: q.currentRevision,
        status: q.status,
        createdAt: q.createdAt,
        enquiryId: q.enquiryId,
        enquiryNumber: q.enquiryNumber,
        orderId: q.orderId,
        orderNumber: q.orderNumber,
        client: {
          clientName: q.clientName,
          clientCode: q.clientCode,
          companyName: q.companyName,
          clientPhone: q.clientPhone,
          clientEmail: q.clientEmail,
          gstin: q.gstin,
          billingAddress: q.billingAddress,
          siteAddress: q.siteAddress,
        },
        company: d.company || null,
        bank: d.bankAccount || null,
        revision: rev.revisionNumber ?? q.currentRevision,
        revisionDate: rev.quoteDate || rev.createdAt || q.createdAt,
        revisionNote: rev.negotiationNotes || null,
        revisions: (d.allRevisions || []).map((x: any) => ({
          quoteDate: x.quoteDate || (x.createdAt || "").slice(0, 10),
          revisionNumber: x.revisionNumber,
          grandTotal: x.grandTotal,
          createdAt: x.createdAt,
          negotiationNotes: x.negotiationNotes,
        })),
        lines: (d.items || []).map((it: any) => ({
          description: it.description,
          unit: it.unit,
          quantity: it.quantity,
          unitRate: it.unitRate,
          amount: it.amount,
          hsnSacCode: it.hsnSacCode,
        })),
        totals: {
          subtotal: rev.subtotal || 0,
          discountAmount: rev.discountAmount || 0,
          discountPercent: rev.discountPercent || 0,
          gstRate: rev.gstRate ?? 18,
          cgstAmount: rev.cgstAmount || 0,
          sgstAmount: rev.sgstAmount || 0,
          igstAmount: rev.igstAmount || 0,
          grandTotal: rev.grandTotal || 0,
        },
        scopeOfWork: rev.scopeOfWork || null,
        terms: rev.termsAndConditions || null,
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [id, revision]);

  useEffect(() => {
    load();
  }, [load]);

  return { data, error, loading, reload: load };
}
