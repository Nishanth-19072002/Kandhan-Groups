"use client";

import { useCallback, useEffect, useState } from "react";
import type { InvoiceDocData } from "./InvoiceDocument";

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface LoadedInvoice {
  doc: InvoiceDocData;
  id: string;
  orderId: string | null;
  enquiryId: string | null;
  paymentStatus: string;
  amountPaid: number;
  balanceAmount: number;
  payments: { id: string; paymentDate: string; amount: number; paymentMode: string; referenceNumber: string | null; notes: string | null }[];
  raw: any;
}

/** Loads an invoice with everything the GST document needs. */
export function useInvoice(id: string) {
  const [data, setData] = useState<LoadedInvoice | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const r = await fetch(`/api/admin/invoices/${id}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Could not load invoice");
      const inv = d.invoice;
      setData({
        id: inv.id,
        orderId: d.order?.id || null,
        enquiryId: d.order?.enquiryId || null,
        paymentStatus: inv.paymentStatus,
        amountPaid: inv.amountPaid,
        balanceAmount: inv.balanceAmount,
        payments: d.payments || [],
        raw: d,
        doc: {
          invoiceType: inv.invoiceType,
          invoiceNumber: inv.invoiceNumber,
          invoiceDate: inv.invoiceDate,
          status: inv.status,
          gstRate: inv.gstRate,
          taxableValue: inv.taxableValue,
          cgstAmount: inv.cgstAmount,
          sgstAmount: inv.sgstAmount,
          igstAmount: inv.igstAmount,
          totalInvoiceAmount: inv.totalInvoiceAmount,
          clientPoNumber: inv.clientPoNumber,
          buyerTin: inv.buyerTin,
          shipToSame: inv.shipToSame,
          shipToName: inv.shipToName,
          shipToAddress: inv.shipToAddress,
          termsAndConditions: inv.termsAndConditions,
          company: d.company || null,
          client: d.client
            ? {
                name: d.client.name,
                clientCode: d.client.clientCode,
                companyName: d.client.companyName,
                phone: d.client.phone,
                email: d.client.email,
                gstin: d.client.gstin,
                billingAddress: d.client.billingAddress,
                siteAddress: d.client.siteAddress,
              }
            : null,
          order: d.order
            ? { orderNumber: d.order.orderNumber, confirmedOn: d.order.confirmedOn, clientPoReference: d.order.clientPoReference, quoteLabel: d.order.quoteLabel, enquiryNumber: d.order.enquiryNumber }
            : null,
          bank: d.bank || null,
          lines: (d.items || []).map((it: any) => ({
            description: it.description,
            hsnSacCode: it.hsnSacCode,
            unit: it.unit,
            quantity: it.quantity,
            unitRate: it.unitRate,
            amount: it.amount,
          })),
        },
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
