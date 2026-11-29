import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { salesInvoices, purchaseBills, clients, vendors, gstMonthlyReconciliations } from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth";
import { getCompany } from "@/lib/server/company";
import { gstSetOff, money } from "@/lib/tax";
import { eq, and, gte, lte, ne } from "drizzle-orm";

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
      clientName: clients.name,
      companyName: clients.companyName,
      clientGstin: clients.gstin,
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

  const purchases = await db
    .select({
      vendorInvoiceNumber: purchaseBills.vendorInvoiceNumber,
      billDate: purchaseBills.billDate,
      category: purchaseBills.category,
      taxableValue: purchaseBills.taxableValue,
      cgstAmount: purchaseBills.cgstAmount,
      sgstAmount: purchaseBills.sgstAmount,
      igstAmount: purchaseBills.igstAmount,
      totalBillAmount: purchaseBills.totalBillAmount,
      itcEligibility: purchaseBills.itcEligibility,
      vendorName: vendors.name,
      vendorGstin: vendors.gstin,
    })
    .from(purchaseBills)
    .innerJoin(vendors, eq(purchaseBills.vendorId, vendors.id))
    .where(and(gte(purchaseBills.billDate, startDate), lte(purchaseBills.billDate, endDate)));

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

  lines.push(row("--- SECTION 2: PURCHASE BILLS (GSTR-3B TABLE 4 ITC) ---"));
  lines.push(row("Supplier Name", "Supplier GSTIN", "Bill No", "Bill Date", "Category", "Taxable Value (INR)", "CGST (INR)", "SGST (INR)", "IGST (INR)", "Total Bill (INR)", "ITC Eligibility"));
  for (const p of purchases) {
    lines.push(row(p.vendorName, p.vendorGstin || "UNREGISTERED", p.vendorInvoiceNumber, p.billDate, p.category, p.taxableValue, p.cgstAmount, p.sgstAmount, p.igstAmount, p.totalBillAmount, p.itcEligibility));
  }
  lines.push("");

  const eligible = purchases.filter((p) => p.itcEligibility === "ELIGIBLE");
  const output = {
    cgst: sum(sales.map((s) => s.cgstAmount)) + (recon?.manualAdjustmentCgst || 0),
    sgst: sum(sales.map((s) => s.sgstAmount)) + (recon?.manualAdjustmentSgst || 0),
    igst: sum(sales.map((s) => s.igstAmount)) + (recon?.manualAdjustmentIgst || 0),
  };
  const credit = {
    cgst: sum(eligible.map((p) => p.cgstAmount)),
    sgst: sum(eligible.map((p) => p.sgstAmount)),
    igst: sum(eligible.map((p) => p.igstAmount)),
  };
  const so = gstSetOff(output, credit);

  lines.push(row("--- SECTION 3: MONTHLY GST SUMMARY ---"));
  lines.push(row("", "CGST", "SGST", "IGST", "Total"));
  lines.push(row("Output tax (incl. adjustments)", output.cgst, output.sgst, output.igst, money(output.cgst + output.sgst + output.igst)));
  lines.push(row("Eligible ITC", credit.cgst, credit.sgst, credit.igst, money(credit.cgst + credit.sgst + credit.igst)));
  lines.push(row("Net payable in cash", so.payableCgst, so.payableSgst, so.payableIgst, so.totalPayable));
  lines.push(row("ITC carried forward", so.carryForwardCgst, so.carryForwardSgst, so.carryForwardIgst, so.totalCarryForward));
  lines.push(row("Taxable outward value", sum(sales.map((s) => s.taxableValue))));
  lines.push(row("Taxable inward value", sum(purchases.map((p) => p.taxableValue))));
  if (recon?.adjustmentReason) lines.push(row("Adjustment reason", recon.adjustmentReason));
  lines.push(row(sales.length === 0 && purchases.length === 0 ? "STATUS: NIL RETURN MONTH" : "STATUS: TAXABLE TRANSACTIONS PROCESSED"));

  // BOM so Excel opens the ₹/Unicode text correctly
  return new NextResponse("﻿" + lines.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="GST_${year}_${padMonth}.csv"`,
    },
  });
}
