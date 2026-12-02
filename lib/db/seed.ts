import { db } from "./index";
import { users, companySettings } from "./schema";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";

async function seed() {
  console.log("🌱 Starting Kandhan Groups CRM database seed...");

  // 1. Company Profile Settings
  const existingCompany = await db.select().from(companySettings).where(eq(companySettings.id, "primary"));
  if (existingCompany.length === 0) {
    await db.insert(companySettings).values({
      id: "primary",
      companyName: "Kandhan Groups",
      phone: "+91 94883 44434",
      email: "kandhangroups@gmail.com",
      address: "Industrial Infrastructure, PMC & Civil Construction, Tamil Nadu, India",
      // GSTIN, PAN and bank accounts are entered in Company Settings — never seeded with placeholders
      gstin: null,
      pan: null,
      defaultTerms:
        "1. 50% advance upon Order Confirmation.\n2. 40% running payment based on stage completion.\n3. 10% balance upon final site handover.\n4. Standard 18% GST applicable on all taxable civil and finishing works.\n5. Rates are valid for 30 days from quote date.",
    });
    console.log("✓ Company Profile seeded");
  }

  // 2. Default Users
  const adminPasswordHash = await bcrypt.hash("Admin@123456", 10);
  const engineerPasswordHash = await bcrypt.hash("Engineer@123", 10);
  const accountantPasswordHash = await bcrypt.hash("Accounts@123", 10);

  const existingAdmin = await db.select().from(users).where(eq(users.email, "admin@kandhangroups.com"));
  if (existingAdmin.length === 0) {
    await db.insert(users).values([
      {
        id: "usr_admin_01",
        name: "Nishanth (Founder & MD)",
        email: "admin@kandhangroups.com",
        passwordHash: adminPasswordHash,
        phone: "+91 94883 44434",
        role: "SUPER_ADMIN",
        isActive: 1,
      },
      {
        id: "usr_eng_01",
        name: "Site Supervisor",
        email: "engineer@kandhangroups.com",
        passwordHash: engineerPasswordHash,
        phone: "+91 98765 43210",
        role: "SITE_ENGINEER",
        isActive: 1,
      },
      {
        id: "usr_acc_01",
        name: "Accounts Desk",
        email: "accounts@kandhangroups.com",
        passwordHash: accountantPasswordHash,
        phone: "+91 91234 56789",
        role: "ACCOUNTANT",
        isActive: 1,
      },
    ]);
    console.log("✓ Default RBAC users seeded (SUPER_ADMIN, SITE_ENGINEER, ACCOUNTANT)");
  }

  console.log("🎉 Database seed completed successfully!");
}

seed().catch((err) => {
  console.error("Seed error:", err);
  process.exit(1);
});

