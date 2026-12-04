import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { salesInvoices, clients, gstMonthlyReconciliations } from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth";
import { getCompany } from "@/lib/server/company";
import { gstSetOff, money } from "@/lib/tax";
import { itcBills } from "@/lib/server/services/purchases";
import { eq, and, gte, lte, ne, sql } from "drizzle-orm";

export async function GET(req: Request) {
  const user = await getAuthenticatedUser();
  if (!user || user.role === "SITE_ENGINEER") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const month = parseInt(url.searchParams.get("month") || String(new Date().getMonth() + 1));
  const year = parseInt(url.searchParams.get("year") || String(new Date().getFullYear()));

  const padMonth = String(month).padStart(2, "0");
  const startDate = `${year}-${padMonth}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const endDate = `${year}-${padMonth}-${String(lastDay).padStart(2, "0")}`;

  const sales = await db
    .select({
      invoiceNumber: salesInvoices.invoiceNumber,
      invoiceDate: salesInvoices.invoiceDate,
      taxableValue: salesInvoices.taxableValue,
      cgstAmount: salesInvoices.cgstAmount,
      sgstAmount: salesInvoices.sgstAmount,
      igstAmount: salesInvoices.igstAmount,
      totalInvoiceAmount: salesInvoices.totalInvoiceAmount,
      gstRate: salesInvoices.gstRate,
      clientName: sql<string>`coalesce(${salesInvoices.buyerName}, ${clients.name})`,
      companyName: sql<string | null>`coalesce(${salesInvoices.buyerCompany}, ${clients.companyName})`,
      clientGstin: sql<string | null>`coalesce(${salesInvoices.buyerGstin}, ${clients.gstin})`,
    })
    .from(salesInvoices)
    .innerJoin(clients, eq(salesInvoices.clientId, clients.id))
    .where(
      and(
        gte(salesInvoices.invoiceDate, startDate),
        lte(salesInvoices.invoiceDate, endDate),
        // Proformas are not supplies and cancelled invoices carry no tax
        ne(salesInvoices.invoiceType, "PROFORMA"),
        eq(salesInvoices.status, "ACTIVE")
      )
    );

  const [company, [recon]] = await Promise.all([
    getCompany(),
    db
      .select()
      .from(gstMonthlyReconciliations)
      .where(and(eq(gstMonthlyReconciliations.filingMonth, month), eq(gstMonthlyReconciliations.filingYear, year))),
  ]);

  // CSV-safe cell: quotes escaped, formula-injection guarded
  const c = (v: unknown) => {
    let t = v === null || v === undefined ? "" : String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(t)) t = "'" + t;
    return `"${t.replace(/"/g, '""')}"`;
  };
  const row = (...cells: unknown[]) => cells.map(c).join(",");
  const sum = (arr: number[]) => money(arr.reduce((a, b) => a + (Number(b) || 0), 0));

  const lines: string[] = [];
  lines.push(row(`${(company.companyName || "Kandhan Groups").toUpperCase()} — MONTHLY GST FILING PACKET (${padMonth}/${year})`));
  lines.push(row(`GSTIN: ${company.gstin || "NOT SET — add it in Company Settings"}`, `Generated On: ${new Date().toISOString()}`));
  lines.push("");

  lines.push(row("--- SECTION 1: SALES INVOICES (GSTR-1 OUTWARD SUPPLIES) ---"));
  lines.push(row("Invoice No", "Date", "Client Name", "Client GSTIN", "SAC Code", "GST Rate %", "Taxable Value (INR)", "CGST (INR)", "SGST (INR)", "IGST (INR)", "Total Invoice (INR)"));
  for (const s of sales) {
    lines.push(row(s.invoiceNumber, s.invoiceDate, `${s.clientName}${s.companyName ? ` (${s.companyName})` : ""}`, s.clientGstin || "UNREGISTERED", company.defaultSacCode, s.gstRate, s.taxableValue, s.cgstAmount, s.sgstAmount, s.igstAmount, s.totalInvoiceAmount));
  }
  lines.push("");

  const output = {
    cgst: sum(sales.map((s) => s.cgstAmount)) + (recon?.manualAdjustmentCgst || 0),
    sgst: sum(sales.map((s) => s.sgstAmount)) + (recon?.manualAdjustmentSgst || 0),
    igst: sum(sales.map((s) => s.igstAmount)) + (recon?.manualAdjustmentIgst || 0),
  };
  const itc = await itcBills(startDate, endDate);
  lines.push(row("--- SECTION 2: PURCHASE BILLS — INPUT TAX CREDIT (GSTR-3B TABLE 4) ---"));
  lines.push(row("Our Ref", "Vendor Bill No", "Bill Date", "Vendor", "Vendor GSTIN", "Taxable Value (INR)", "CGST (INR)", "SGST (INR)", "IGST (INR)", "Total (INR)", "ITC"));
  for (const b of itc.bills) {
    const counted = itc.eligible.includes(b);
    lines.push(row(b.billNumber, b.vendorBillNo || "", b.billDate, b.vendorName, b.vendorGstin || "UNREGISTERED", b.taxableValue, b.cgstAmount, b.sgstAmount, b.igstAmount, b.totalAmount, counted ? "CLAIMED" : b.status === "ENTERED" ? "NOT VERIFIED" : "NOT CLAIMED"));
  }
  lines.push("");
  const credit = { cgst: sum(itc.eligible.map((b) => b.cgstAmount)), sgst: sum(itc.eligible.map((b) => b.sgstAmount)), igst: sum(itc.eligible.map((b) => b.igstAmount)) };
  const so = gstSetOff(output, credit);

  lines.push(row("--- SECTION 3: MONTHLY GST SUMMARY ---"));
  lines.push(row("", "CGST", "SGST", "IGST", "Total"));
  lines.push(row("Output tax (incl. adjustments)", output.cgst, output.sgst, output.igst, money(output.cgst + output.sgst + output.igst)));
  lines.push(row("Input tax credit (verified bills)", credit.cgst, credit.sgst, credit.igst, money(credit.cgst + credit.sgst + credit.igst)));
  lines.push(row("Net payable in cash", so.payableCgst, so.payableSgst, so.payableIgst, so.totalPayable));
  if (so.totalCarryForward > 0) lines.push(row("ITC carried forward", so.carryForwardCgst, so.carryForwardSgst, so.carryForwardIgst, so.totalCarryForward));
  lines.push(row("Taxable outward value", sum(sales.map((s) => s.taxableValue))));
  if (recon?.adjustmentReason) lines.push(row("Adjustment reason", recon.adjustmentReason));
  lines.push(row(sales.length === 0 && itc.bills.length === 0 ? "STATUS: NIL RETURN MONTH" : "STATUS: TAXABLE TRANSACTIONS PROCESSED"));

  // BOM so Excel opens the ₹/Unicode text correctly
  return new NextResponse("﻿" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="GST_${year}_${padMonth}.csv"`,
    },
  });
}
