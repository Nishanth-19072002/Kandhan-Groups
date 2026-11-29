import { isValidGstin } from "@/lib/tax";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { companySettings } from "@/lib/db/schema";
import { getAuthenticatedUser } from "@/lib/auth";
import { eq } from "drizzle-orm";

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user || user.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  try {
    const [settings] = await db.select().from(companySettings).where(eq(companySettings.id, "primary"));
    return NextResponse.json({ settings });
  } catch (error) {
    console.error("Fetch settings error:", error);
    return NextResponse.json({ error: "Failed to fetch settings" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const user = await getAuthenticatedUser();
  if (!user || user.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  try {
    const body = await req.json();
    const {
      companyName,
      address,
      phone,
      email,
      gstin,
      pan,
      defaultTerms,
      docPrefix,
      defaultGstRate,
      defaultSacCode,
    } = body;

    const cleanGstin = gstin ? String(gstin).trim().toUpperCase() : null;
    if (cleanGstin && !isValidGstin(cleanGstin)) {
      return NextResponse.json({ error: "GSTIN must be 15 characters, starting with the 2-digit state code (e.g. 29 for Karnataka)." }, { status: 400 });
    }
    const extras = {
      docPrefix: String(docPrefix || "KG").replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase() || "KG",
      defaultGstRate: Number.isFinite(Number(defaultGstRate)) && Number(defaultGstRate) >= 0 ? Number(defaultGstRate) : 18,
      defaultSacCode: String(defaultSacCode || "9954").trim().slice(0, 8),
    };

    const [existing] = await db.select().from(companySettings).where(eq(companySettings.id, "primary"));

    if (existing) {
      await db
        .update(companySettings)
        .set({
          companyName: companyName?.trim() || "Kandhan Groups",
          address: address || null,
          phone: phone || null,
          email: email || null,
          gstin: cleanGstin,
          pan: pan ? pan.trim().toUpperCase() : null,
          defaultTerms: defaultTerms || null,
          ...extras,
        })
        .where(eq(companySettings.id, "primary"));
    } else {
      await db.insert(companySettings).values({
        id: "primary",
        companyName: companyName?.trim() || "Kandhan Groups",
        address,
        phone,
        email,
        gstin: cleanGstin,
        pan,
        defaultTerms,
        ...extras,
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Update settings error:", error);
    return NextResponse.json({ error: "Failed to update settings" }, { status: 500 });
  }
}

