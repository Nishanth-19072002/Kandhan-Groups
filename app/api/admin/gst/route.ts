import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  salesInvoices,
  clients,
  gstMonthlyReconciliations,
} from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth";
import { gstSetOff, money } from "@/lib/tax";
import { itcBills } from "@/lib/server/services/purchases";
import { eq, sql, and, gte, lte, ne } from "drizzle-orm";
import crypto from "crypto";

export async function GET(req: Request) {
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Site Engineers cannot access GST
  if (user.role === "SITE_ENGINEER") {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }

  const url = new URL(req.url);
  const month = parseInt(url.searchParams.get("month") || String(new Date().getMonth() + 1));
  const year = parseInt(url.searchParams.get("year") || String(new Date().getFullYear()));

  try {
    // Format start and end date for month: YYYY-MM-01 to YYYY-MM-31
    const padMonth = String(month).padStart(2, "0");
    const startDate = `${year}-${padMonth}-01`;
    const lastDay = new Date(year, month, 0).getDate();
    const endDate = `${year}-${padMonth}-${String(lastDay).padStart(2, "0")}`;

    // 1. Fetch Sales Invoices for this month
    const sales = await db
      .select({
        id: salesInvoices.id,
        invoiceNumber: salesInvoices.invoiceNumber,
        invoiceDate: salesInvoices.invoiceDate,
        taxableValue: salesInvoices.taxableValue,
        gstRate: salesInvoices.gstRate,
        cgstAmount: salesInvoices.cgstAmount,
        sgstAmount: salesInvoices.sgstAmount,
        igstAmount: salesInvoices.igstAmount,
        totalInvoiceAmount: salesInvoices.totalInvoiceAmount,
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


    // Compute Sales Totals (Outward Supplies - GSTR-1)
    let totalOutwardTaxable = 0;
    let outputCgst = 0;
    let outputSgst = 0;
    let outputIgst = 0;
    let b2bSalesCount = 0;
    let b2cSalesCount = 0;

    for (const s of sales) {
      totalOutwardTaxable += s.taxableValue;
      outputCgst += s.cgstAmount;
      outputSgst += s.sgstAmount;
      outputIgst += s.igstAmount;
      if (s.clientGstin) b2bSalesCount++;
      else b2cSalesCount++;
    }

    // Input tax credit: verified GST bills (ITC-eligible, vendor has a GSTIN) dated in this month
    const itc = await itcBills(startDate, endDate);
    const sumOf = (k: "taxableValue" | "cgstAmount" | "sgstAmount" | "igstAmount") => money(itc.eligible.reduce((a, b) => a + b[k], 0));
    const totalInwardTaxable = sumOf("taxableValue");
    const inputEligibleCgst = sumOf("cgstAmount");
    const inputEligibleSgst = sumOf("sgstAmount");
    const inputEligibleIgst = sumOf("igstAmount");

    totalOutwardTaxable = money(totalOutwardTaxable); outputCgst = money(outputCgst); outputSgst = money(outputSgst); outputIgst = money(outputIgst);

    // 3. Fetch existing saved reconciliation record & adjustments if any
    const [savedRecon] = await db
      .select()
      .from(gstMonthlyReconciliations)
      .where(
        and(
          eq(gstMonthlyReconciliations.filingMonth, month),
          eq(gstMonthlyReconciliations.filingYear, year)
        )
      );

    const adjCgst = savedRecon?.manualAdjustmentCgst || 0;
    const adjSgst = savedRecon?.manualAdjustmentSgst || 0;
    const adjIgst = savedRecon?.manualAdjustmentIgst || 0;
    const adjReason = savedRecon?.adjustmentReason || "";
    const filingStatus = savedRecon?.status || "DRAFT";

    // Net Liability Calculation
    const totalOutput = outputCgst + outputSgst + outputIgst;
    const totalInput = inputEligibleCgst + inputEligibleSgst + inputEligibleIgst;
    const totalAdj = adjCgst + adjSgst + adjIgst;

    const setOff = gstSetOff(
      { cgst: outputCgst + adjCgst, sgst: outputSgst + adjSgst, igst: outputIgst + adjIgst },
      { cgst: inputEligibleCgst, sgst: inputEligibleSgst, igst: inputEligibleIgst }
    );
    const netPayableCgst = setOff.payableCgst;
    const netPayableSgst = setOff.payableSgst;
    const netPayableIgst = setOff.payableIgst;
    const totalNetPayable = setOff.totalPayable;
    const itcCarriedForward = setOff.totalCarryForward;
    void totalAdj;

    const isNilReturn = sales.length === 0 && itc.bills.length === 0;

    return NextResponse.json({
      month,
      year,
      isNilReturn,
      filingStatus,
      summary: {
        totalOutwardTaxable,
        outputCgst,
        outputSgst,
        outputIgst,
        totalOutput,
        totalInwardTaxable,
        inputEligibleCgst,
        inputEligibleSgst,
        inputEligibleIgst,
        totalInput,
        adjCgst,
        adjSgst,
        adjIgst,
        adjReason,
        netPayableCgst,
        netPayableSgst,
        netPayableIgst,
        totalNetPayable,
        itcCarriedForward,
        b2bSalesCount,
        b2cSalesCount,
        billsToVerify: itc.pending,
      },
      sales,
      purchases: itc.bills.map((b) => ({ ...b, counted: itc.eligible.includes(b) })),
    });
  } catch (error) {
    console.error("Fetch GST reconciliation error:", error);
    return NextResponse.json({ error: "Failed to fetch GST data" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const user = await getAuthenticatedUser();
  if (!user || user.role === "SITE_ENGINEER") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const {
      month,
      year,
      adjCgst = 0,
      adjSgst = 0,
      adjIgst = 0,
      adjustmentReason = "",
      status = "DRAFT",
    } = body;

    // Snapshot of the month's figures, so a filed month keeps exactly what was filed
    const snapRes = await GET(new Request(`http://local/api/admin/gst?month=${month}&year=${year}`));
    const snap = (await snapRes.json()).summary || {};
    const figures = {
      totalOutwardTaxable: snap.totalOutwardTaxable || 0,
      outputCgst: snap.outputCgst || 0,
      outputSgst: snap.outputSgst || 0,
      outputIgst: snap.outputIgst || 0,
      totalInwardTaxable: snap.totalInwardTaxable || 0,
      inputEligibleCgst: snap.inputEligibleCgst || 0,
      inputEligibleSgst: snap.inputEligibleSgst || 0,
      inputEligibleIgst: snap.inputEligibleIgst || 0,
      netPayableCgst: snap.netPayableCgst || 0,
      netPayableSgst: snap.netPayableSgst || 0,
      netPayableIgst: snap.netPayableIgst || 0,
      filedOn: status === "FILED" ? new Date().toISOString().slice(0, 10) : null,
    };

    const [existing] = await db
      .select()
      .from(gstMonthlyReconciliations)
      .where(
        and(
          eq(gstMonthlyReconciliations.filingMonth, month),
          eq(gstMonthlyReconciliations.filingYear, year)
        )
      );

    if (existing) {
      await db
        .update(gstMonthlyReconciliations)
        .set({
          manualAdjustmentCgst: Number(adjCgst),
          manualAdjustmentSgst: Number(adjSgst),
          manualAdjustmentIgst: Number(adjIgst),
          adjustmentReason,
          status,
          ...figures,
        })
        .where(eq(gstMonthlyReconciliations.id, existing.id));
    } else {
      await db.insert(gstMonthlyReconciliations).values({
        id: "gst_" + crypto.randomUUID().slice(0, 8),
        filingMonth: month,
        filingYear: year,
        returnType: "GSTR_3B",
        manualAdjustmentCgst: Number(adjCgst),
        manualAdjustmentSgst: Number(adjSgst),
        manualAdjustmentIgst: Number(adjIgst),
        adjustmentReason,
        status,
        ...figures,
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Save GST adjustments error:", error);
    return NextResponse.json({ error: "Failed to save GST adjustments" }, { status: 500 });
  }
}

