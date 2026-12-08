import { sqliteTable, text, integer, real, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

// 1. Users & RBAC
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  phone: text("phone"),
  role: text("role", { enum: ["SUPER_ADMIN", "SITE_ENGINEER", "ACCOUNTANT"] }).notNull(),
  isActive: integer("is_active").notNull().default(1),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").default(sql`CURRENT_TIMESTAMP`),
});

// 2. Clients
export const clients = sqliteTable("clients", {
  id: text("id").primaryKey(),
  clientCode: text("client_code"), // KG/C/0001 (unique index)
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  email: text("email"),
  companyName: text("company_name"),
  gstin: text("gstin"),
  billingAddress: text("billing_address"),
  siteAddress: text("site_address"),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
}, (t) => [
  index("idx_clients_phone").on(t.phone),
  uniqueIndex("uq_clients_code").on(t.clientCode),
]);

// 3. Enquiries
export const enquiries = sqliteTable("enquiries", {
  id: text("id").primaryKey(),
  enquiryNumber: text("enquiry_number"), // KG/ENQ/26-27/001 (unique index)
  clientId: text("client_id").notNull().references(() => clients.id, { onDelete: "cascade" }),
  assignedToUserId: text("assigned_to_user_id").references(() => users.id),
  workType: text("work_type").notNull(),
  siteLocation: text("site_location").notNull(),
  description: text("description"),
  estimatedBudget: real("estimated_budget"),
  status: text("status", {
    // Set automatically: OPEN → QUOTATION_SENT (quote made) → CONFIRMED (sales order). CANCELLED is manual.
    enum: ["OPEN", "QUOTATION_SENT", "CONFIRMED", "CANCELLED"],
  }).notNull().default("OPEN"),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").default(sql`CURRENT_TIMESTAMP`),
}, (t) => [
  index("idx_enquiries_client").on(t.clientId),
  uniqueIndex("uq_enquiries_number").on(t.enquiryNumber),
  index("idx_enquiries_status").on(t.status),
  index("idx_enquiries_created").on(t.createdAt),
]);

// 4. Followups
export const followups = sqliteTable("followups", {
  id: text("id").primaryKey(),
  enquiryId: text("enquiry_id").notNull().references(() => enquiries.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id),
  channel: text("channel", {
    enum: ["PHONE_CALL", "WHATSAPP", "SITE_MEETING", "OFFICE_VISIT"],
  }).notNull().default("PHONE_CALL"),
  notes: text("notes").notNull(),
  followupDate: text("followup_date").notNull(),
  nextReminderDate: text("next_reminder_date"),
  // Optional: the specific document this follow-up is about (null = the enquiry itself)
  entityType: text("entity_type", { enum: ["ENQUIRY", "QUOTATION", "ORDER", "INVOICE"] }),
  entityId: text("entity_id"),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
}, (t) => [
  index("idx_followups_enquiry").on(t.enquiryId),
  index("idx_followups_reminder").on(t.nextReminderDate),
]);

// 5. Quotations
// The client is reached through the enquiry (single chain: client → enquiry → quotation).
export const quotations = sqliteTable("quotations", {
  id: text("id").primaryKey(),
  enquiryId: text("enquiry_id").notNull().references(() => enquiries.id),
  quoteNumber: text("quote_number").notNull().unique(), // KG/Q/26-27/001
  currentRevision: integer("current_revision").notNull().default(0), // 0 = original, 1 = R1 …
  status: text("status", {
    enum: ["DRAFT", "PENDING_APPROVAL", "SENT_TO_CLIENT", "REVISED", "CONFIRMED", "DECLINED"],
  }).notNull().default("DRAFT"),
  createdByUserId: text("created_by_user_id").references(() => users.id),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").default(sql`CURRENT_TIMESTAMP`),
}, (t) => [
  index("idx_quotations_enquiry").on(t.enquiryId),
  index("idx_quotations_created").on(t.createdAt),
]);

// 6. Quotation Revisions
export const quotationRevisions = sqliteTable("quotation_revisions", {
  id: text("id").primaryKey(),
  quotationId: text("quotation_id").notNull().references(() => quotations.id, { onDelete: "cascade" }),
  revisionNumber: integer("revision_number").notNull(),
  subtotal: real("subtotal").notNull().default(0),
  gstRate: real("gst_rate").notNull().default(18.0),
  cgstAmount: real("cgst_amount").notNull().default(0),
  sgstAmount: real("sgst_amount").notNull().default(0),
  igstAmount: real("igst_amount").notNull().default(0),
  discountAmount: real("discount_amount").notNull().default(0),
  discountPercent: real("discount_percent").notNull().default(0), // what the user typed; amount is derived
  grandTotal: real("grand_total").notNull().default(0),
  totalCost: real("total_cost").default(0),
  totalMargin: real("total_margin").default(0),
  overallMarginPercent: real("overall_margin_percent").default(0),
  quoteDate: text("quote_date"), // date printed on this version (editable)
  negotiationNotes: text("negotiation_notes"),
  scopeOfWork: text("scope_of_work"),
  termsAndConditions: text("terms_and_conditions"),
  bankAccountId: text("bank_account_id"),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
}, (t) => [
  uniqueIndex("uq_revisions_quote_rev").on(t.quotationId, t.revisionNumber),
]);

// 7. Quotation Items
export const quotationItems = sqliteTable("quotation_items", {
  id: text("id").primaryKey(),
  revisionId: text("revision_id").notNull().references(() => quotationRevisions.id, { onDelete: "cascade" }),
  itemOrder: integer("item_order").notNull().default(0),
  description: text("description").notNull(),
  hsnSacCode: text("hsn_sac_code"), // optional, entered per item
  unit: text("unit").notNull().default(""), // optional: sq.ft, r.ft, nos, lump sum…
  quantity: real("quantity").notNull(),
  costRate: real("cost_rate").default(0), // Internal Base Cost (Hidden on Letterhead/PDF)
  marginPercent: real("margin_percent").default(0), // Profit Margin % (Hidden on Letterhead/PDF)
  unitRate: real("unit_rate").notNull(), // Client Quoted Rate
  amount: real("amount").notNull(),
}, (t) => [
  index("idx_quote_items_revision").on(t.revisionId),
]);

// 8. Sales Orders (table name kept as order_confirmations). Created when a quotation version is confirmed.
export const orderConfirmations = sqliteTable("order_confirmations", {
  id: text("id").primaryKey(),
  orderNumber: text("order_number").notNull().unique(), // KG/SO/26-27/001
  // Enquiry and client are reached through the quotation (single chain)
  quotationId: text("quotation_id").notNull().references(() => quotations.id),
  confirmedRevisionId: text("confirmed_revision_id").notNull().references(() => quotationRevisions.id),
  confirmedOn: text("confirmed_on").notNull(), // date of confirmation
  clientPoReference: text("client_po_reference"),
  bankAccountId: text("bank_account_id"),
  // Second step after the sales order is made: the order is confirmed (date + who). Empty = not yet confirmed.
  orderConfirmedAt: text("order_confirmed_at"),
  orderConfirmedByUserId: text("order_confirmed_by_user_id").references(() => users.id),
  // Items, value, GST and terms are the confirmed version's (confirmedRevisionId) — never stored twice
  status: text("status", {
    enum: ["ACTIVE", "IN_PROGRESS", "COMPLETED", "ON_HOLD"],
  }).notNull().default("ACTIVE"),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
}, (t) => [
  uniqueIndex("uq_orders_quotation").on(t.quotationId),
]);

// 10. Sales Invoices (Output GST). Raised from a Sales Order (bills its confirmed items) or directly for a client.
//     Bill-to (buyer_*) and the seller's details + bank (seller_snapshot) are saved on the invoice when issued,
//     so an issued invoice never changes when the client or company record is edited later.
//     invoice_type only marks old proformas kept for the record; new invoices are always TAX_INVOICE.
export const salesInvoices = sqliteTable("sales_invoices", {
  id: text("id").primaryKey(),
  orderConfirmationId: text("order_confirmation_id").references(() => orderConfirmations.id),
  clientId: text("client_id").notNull().references(() => clients.id),
  invoiceNumber: text("invoice_number").notNull().unique(), // KG/INV/26-27/001
  invoiceType: text("invoice_type", {
    enum: ["TAX_INVOICE", "PROFORMA", "BILL_OF_SUPPLY", "REVISED_INVOICE"],
  }).notNull().default("TAX_INVOICE"),
  invoiceDate: text("invoice_date").notNull(),
  taxableValue: real("taxable_value").notNull(),
  gstRate: real("gst_rate").notNull().default(18.0),
  cgstAmount: real("cgst_amount").notNull().default(0),
  sgstAmount: real("sgst_amount").notNull().default(0),
  igstAmount: real("igst_amount").notNull().default(0),
  totalInvoiceAmount: real("total_invoice_amount").notNull(),
  amountPaid: real("amount_paid").notNull().default(0),
  balanceAmount: real("balance_amount").notNull(),
  paymentStatus: text("payment_status", {
    enum: ["UNPAID", "PARTIAL", "PAID"],
  }).notNull().default("UNPAID"),
  clientPoNumber: text("client_po_number"), // printed; defaults to the sales order's PO
  buyerTin: text("buyer_tin"),
  buyerName: text("buyer_name"),
  buyerCompany: text("buyer_company"),
  buyerPhone: text("buyer_phone"),
  buyerEmail: text("buyer_email"),
  buyerAddress: text("buyer_address"),
  buyerGstin: text("buyer_gstin"),
  shipToSame: integer("ship_to_same", { mode: "boolean" }).notNull().default(true),
  shipToName: text("ship_to_name"),
  shipToAddress: text("ship_to_address"),
  termsAndConditions: text("terms_and_conditions"),
  sellerSnapshot: text("seller_snapshot"), // JSON { company, bank } at issue time
  // Issued invoices are never deleted (GST record keeping) — they are cancelled.
  status: text("status", { enum: ["ACTIVE", "CANCELLED"] }).notNull().default("ACTIVE"),
  cancelledAt: text("cancelled_at"),
  cancelReason: text("cancel_reason"),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
}, (t) => [
  index("idx_invoices_client").on(t.clientId),
  index("idx_invoices_order").on(t.orderConfirmationId),
  index("idx_invoices_date").on(t.invoiceDate),
  // One active tax invoice per sales order (partial index created in migration 011)
]);

// 11. Invoice Payments
export const invoicePayments = sqliteTable("invoice_payments", {
  id: text("id").primaryKey(),
  invoiceId: text("invoice_id").notNull().references(() => salesInvoices.id, { onDelete: "cascade" }),
  paymentDate: text("payment_date").notNull(),
  amount: real("amount").notNull(),
  paymentMode: text("payment_mode", {
    enum: ["NEFT_RTGS", "UPI", "CHEQUE", "CASH"],
  }).notNull(),
  referenceNumber: text("reference_number"),
  notes: text("notes"),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
}, (t) => [
  index("idx_payments_invoice").on(t.invoiceId),
]);

// 16. Monthly GST Reconciliations
export const gstMonthlyReconciliations = sqliteTable("gst_monthly_reconciliations", {
  id: text("id").primaryKey(),
  filingMonth: integer("filing_month").notNull(), // 1 to 12
  filingYear: integer("filing_year").notNull(),
  returnType: text("return_type", {
    enum: ["GSTR_1", "GSTR_3B", "NIL_RETURN"],
  }).notNull(),
  totalOutwardTaxable: real("total_outward_taxable").notNull().default(0),
  outputCgst: real("output_cgst").notNull().default(0),
  outputSgst: real("output_sgst").notNull().default(0),
  outputIgst: real("output_igst").notNull().default(0),
  totalInwardTaxable: real("total_inward_taxable").notNull().default(0),
  inputEligibleCgst: real("input_eligible_cgst").notNull().default(0),
  inputEligibleSgst: real("input_eligible_sgst").notNull().default(0),
  inputEligibleIgst: real("input_eligible_igst").notNull().default(0),
  manualAdjustmentCgst: real("manual_adjustment_cgst").notNull().default(0),
  manualAdjustmentSgst: real("manual_adjustment_sgst").notNull().default(0),
  manualAdjustmentIgst: real("manual_adjustment_igst").notNull().default(0),
  adjustmentReason: text("adjustment_reason"),
  netPayableCgst: real("net_payable_cgst").notNull().default(0),
  netPayableSgst: real("net_payable_sgst").notNull().default(0),
  netPayableIgst: real("net_payable_igst").notNull().default(0),
  status: text("status", {
    enum: ["DRAFT", "READY_FOR_AUDITOR", "FILED"],
  }).notNull().default("DRAFT"),
  filedOn: text("filed_on"),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
}, (t) => [
  uniqueIndex("uq_gst_period").on(t.filingYear, t.filingMonth),
]);

// 17. Company Settings & Profile
export const companySettings = sqliteTable("company_settings", {
  id: text("id").primaryKey().default("primary"),
  companyName: text("company_name").notNull().default("Kandhan Groups"),
  address: text("address"),
  phone: text("phone"),
  email: text("email"),
  gstin: text("gstin"),
  pan: text("pan"),
  defaultTerms: text("default_terms"),
  docPrefix: text("doc_prefix").notNull().default("KG"), // KG -> KG/INV/26-27/001
  defaultGstRate: real("default_gst_rate").notNull().default(18),
  defaultSacCode: text("default_sac_code").notNull().default("9954"),
});

// 18. Company Bank Accounts (Multi-Bank Registry)
export const companyBankAccounts = sqliteTable("company_bank_accounts", {
  id: text("id").primaryKey(),
  accountNickname: text("account_nickname").notNull(),
  bankName: text("bank_name").notNull(),
  accountHolderName: text("account_holder_name").notNull().default("Kandhan Groups"),
  accountNumber: text("account_number").notNull(),
  ifscCode: text("ifsc_code").notNull(),
  branch: text("branch"),
  upiId: text("upi_id"),
  isDefault: integer("is_default", { mode: "boolean" }).default(false),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
});

// 20. Audit Trail
export const auditLogs = sqliteTable("audit_logs", {
  id: text("id").primaryKey(),
  userId: text("user_id").references(() => users.id),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  details: text("details"),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
}, (t) => [
  index("idx_audit_entity").on(t.entityType, t.entityId),
]);

// 21. Contacts Book — everyone the business works with: workers, suppliers, contractors, services.
//     What they do / supply = tags; rates & talks = dated notes. (Vendors for purchases are a separate list.)
export const networkContacts = sqliteTable("network_contacts", {
  id: text("id").primaryKey(),
  firmName: text("firm_name"),
  contactPerson: text("contact_person").notNull(),
  phone: text("phone").notNull(),
  alternatePhone: text("alternate_phone"),
  email: text("email"),
  city: text("city").notNull().default(""), // area / city
  areaLocality: text("area_locality"),
  fullAddress: text("full_address"),
  gstin: text("gstin"),
  isActive: integer("is_active", { mode: "boolean" }).default(true),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").default(sql`CURRENT_TIMESTAMP`),
}, (t) => [index("idx_contacts_phone").on(t.phone)]);

// 22. Tags: typed freely ("paint", "mason", "jcb"…), created the first time they are used.
export const tags = sqliteTable("tags", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(), // stored lower-case
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
});

export const contactTags = sqliteTable("contact_tags", {
  contactId: text("contact_id").notNull().references(() => networkContacts.id, { onDelete: "cascade" }),
  tagId: text("tag_id").notNull().references(() => tags.id, { onDelete: "cascade" }),
}, (t) => [index("idx_contact_tags_tag").on(t.tagId)]);

// 23. Dated notes on a contact — e.g. "Asian Royale ₹310/L, Berger ₹295/L, 2 days delivery"
export const contactNotes = sqliteTable("contact_notes", {
  id: text("id").primaryKey(),
  contactId: text("contact_id").notNull().references(() => networkContacts.id, { onDelete: "cascade" }),
  note: text("note").notNull(),
  notedOn: text("noted_on").notNull(),
  createdByUserId: text("created_by_user_id").references(() => users.id),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
}, (t) => [index("idx_contact_notes_contact").on(t.contactId)]);

// 26. Purchases. Vendors are their own list (separate from the Contacts Book). A purchase order is optional:
//     local vendors are billed directly. Every PO / bill / payment can be tagged to a sales order (site).
export const vendors = sqliteTable("vendors", {
  id: text("id").primaryKey(),
  firmName: text("firm_name"),
  contactPerson: text("contact_person").notNull(),
  phone: text("phone").notNull(),
  alternatePhone: text("alternate_phone"),
  email: text("email"),
  city: text("city").notNull().default(""),
  fullAddress: text("full_address"),
  gstin: text("gstin"),
  isActive: integer("is_active", { mode: "boolean" }).default(true),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").default(sql`CURRENT_TIMESTAMP`),
}, (t) => [index("idx_vendors_phone").on(t.phone)]);

export const purchaseOrders = sqliteTable("purchase_orders", {
  id: text("id").primaryKey(),
  poNumber: text("po_number").notNull().unique(), // KG/PO/26-27/001
  vendorId: text("vendor_id").notNull().references(() => vendors.id),
  orderConfirmationId: text("order_confirmation_id").references(() => orderConfirmations.id),
  poDate: text("po_date").notNull(),
  deliveryAddress: text("delivery_address"),
  terms: text("terms"),
  taxableValue: real("taxable_value").notNull().default(0),
  cgstAmount: real("cgst_amount").notNull().default(0),
  sgstAmount: real("sgst_amount").notNull().default(0),
  igstAmount: real("igst_amount").notNull().default(0),
  totalAmount: real("total_amount").notNull().default(0),
  vendorName: text("vendor_name"),
  vendorGstin: text("vendor_gstin"),
  status: text("status", { enum: ["OPEN", "BILLED", "CANCELLED"] }).notNull().default("OPEN"),
  createdByUserId: text("created_by_user_id").references(() => users.id),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
}, (t) => [index("idx_po_vendor").on(t.vendorId), index("idx_po_order").on(t.orderConfirmationId)]);

export const purchaseOrderItems = sqliteTable("purchase_order_items", {
  id: text("id").primaryKey(),
  purchaseOrderId: text("purchase_order_id").notNull().references(() => purchaseOrders.id, { onDelete: "cascade" }),
  itemOrder: integer("item_order").notNull().default(0),
  description: text("description").notNull(),
  hsnSacCode: text("hsn_sac_code"),
  unit: text("unit"),
  quantity: real("quantity").notNull().default(1),
  unitRate: real("unit_rate").notNull(),
  gstRate: real("gst_rate").notNull().default(0),
  amount: real("amount").notNull(), // ex-GST
}, (t) => [index("idx_po_items").on(t.purchaseOrderId)]);

// Vendor's bill. paid / balance / payment status are recalculated from vendor_payment_allocations.
export const purchaseBills = sqliteTable("purchase_bills", {
  id: text("id").primaryKey(),
  billNumber: text("bill_number").notNull().unique(), // our number KG/PB/26-27/001
  vendorId: text("vendor_id").notNull().references(() => vendors.id),
  vendorBillNo: text("vendor_bill_no"), // the number printed on the vendor's bill
  billDate: text("bill_date").notNull(),
  purchaseOrderId: text("purchase_order_id").references(() => purchaseOrders.id),
  orderConfirmationId: text("order_confirmation_id").references(() => orderConfirmations.id),
  hasGst: integer("has_gst", { mode: "boolean" }).notNull().default(true),
  itcEligible: integer("itc_eligible", { mode: "boolean" }).notNull().default(true),
  taxableValue: real("taxable_value").notNull().default(0),
  cgstAmount: real("cgst_amount").notNull().default(0),
  sgstAmount: real("sgst_amount").notNull().default(0),
  igstAmount: real("igst_amount").notNull().default(0),
  roundOff: real("round_off").notNull().default(0),
  totalAmount: real("total_amount").notNull(),
  amountPaid: real("amount_paid").notNull().default(0),
  balanceAmount: real("balance_amount").notNull().default(0),
  paymentStatus: text("payment_status", { enum: ["UNPAID", "PARTIAL", "PAID"] }).notNull().default("UNPAID"),
  vendorName: text("vendor_name"), // saved at entry
  vendorGstin: text("vendor_gstin"),
  notes: text("notes"),
  status: text("status", { enum: ["ENTERED", "VERIFIED", "CANCELLED"] }).notNull().default("ENTERED"),
  createdByUserId: text("created_by_user_id").references(() => users.id),
  verifiedByUserId: text("verified_by_user_id").references(() => users.id),
  verifiedAt: text("verified_at"),
  cancelledAt: text("cancelled_at"),
  cancelReason: text("cancel_reason"),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
}, (t) => [index("idx_pb_vendor").on(t.vendorId), index("idx_pb_order").on(t.orderConfirmationId), index("idx_pb_date").on(t.billDate)]);

export const purchaseBillItems = sqliteTable("purchase_bill_items", {
  id: text("id").primaryKey(),
  purchaseBillId: text("purchase_bill_id").notNull().references(() => purchaseBills.id, { onDelete: "cascade" }),
  itemOrder: integer("item_order").notNull().default(0),
  description: text("description").notNull(),
  hsnSacCode: text("hsn_sac_code"),
  unit: text("unit"),
  quantity: real("quantity").notNull().default(1),
  unitRate: real("unit_rate").notNull(),
  gstRate: real("gst_rate").notNull().default(0),
  amount: real("amount").notNull(), // ex-GST
}, (t) => [index("idx_pb_items").on(t.purchaseBillId)]);

// Money paid to a vendor. Settles a chosen bill, else the oldest bills first; anything left is an advance.
export const vendorPayments = sqliteTable("vendor_payments", {
  id: text("id").primaryKey(),
  voucherNumber: text("voucher_number").notNull().unique(), // KG/VP/26-27/001
  vendorId: text("vendor_id").notNull().references(() => vendors.id),
  paymentDate: text("payment_date").notNull(),
  amount: real("amount").notNull(), // money actually paid
  tdsAmount: real("tds_amount").notNull().default(0), // TDS deducted (also settles the bill)
  paymentMode: text("payment_mode", { enum: ["NEFT_RTGS", "UPI", "CHEQUE", "CASH"] }).notNull().default("NEFT_RTGS"),
  referenceNumber: text("reference_number"),
  notes: text("notes"),
  purchaseBillId: text("purchase_bill_id").references(() => purchaseBills.id), // chosen bill (optional)
  orderConfirmationId: text("order_confirmation_id").references(() => orderConfirmations.id), // site (optional)
  createdByUserId: text("created_by_user_id").references(() => users.id),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
}, (t) => [index("idx_vp_vendor").on(t.vendorId)]);

export const vendorPaymentAllocations = sqliteTable("vendor_payment_allocations", {
  id: text("id").primaryKey(),
  vendorPaymentId: text("vendor_payment_id").notNull().references(() => vendorPayments.id, { onDelete: "cascade" }),
  purchaseBillId: text("purchase_bill_id").notNull().references(() => purchaseBills.id, { onDelete: "cascade" }),
  amount: real("amount").notNull(),
}, (t) => [index("idx_vpa_payment").on(t.vendorPaymentId), index("idx_vpa_bill").on(t.purchaseBillId)]);

// 27. Site Expenses — a site (optionally a sales order), the people assigned to it, and one ledger:
//     ADVANCE (we give cash) · EXPENSE (they spend, with proof) · SETTLEMENT (we pay them what they spent from
//     their own pocket) · RETURN (they give back unused cash). Balance per person = advances + settlements
//     − expenses − returns (rejected entries excluded): + = cash with them, − = we owe them.
export const expenseSites = sqliteTable("expense_sites", {
  id: text("id").primaryKey(),
  siteCode: text("site_code").notNull().unique(), // KG/ST/26-27/001
  name: text("name").notNull(),
  location: text("location"),
  orderConfirmationId: text("order_confirmation_id").references(() => orderConfirmations.id),
  notes: text("notes"),
  status: text("status", { enum: ["ACTIVE", "CLOSED"] }).notNull().default("ACTIVE"),
  createdByUserId: text("created_by_user_id").references(() => users.id),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
  closedAt: text("closed_at"),
}, (t) => [index("idx_expense_sites_order").on(t.orderConfirmationId)]);

export const expenseSiteMembers = sqliteTable("expense_site_members", {
  siteId: text("site_id").notNull().references(() => expenseSites.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id),
  addedAt: text("added_at").default(sql`CURRENT_TIMESTAMP`),
}, (t) => [index("idx_expense_members_user").on(t.userId)]);

export const siteExpenseEntries = sqliteTable("site_expense_entries", {
  id: text("id").primaryKey(),
  voucherNumber: text("voucher_number").notNull().unique(), // KG/SE/26-27/001
  siteId: text("site_id").notNull().references(() => expenseSites.id),
  userId: text("user_id").notNull().references(() => users.id), // whose wallet
  entryType: text("entry_type", { enum: ["ADVANCE", "EXPENSE", "SETTLEMENT", "RETURN"] }).notNull(),
  amount: real("amount").notNull(),
  entryDate: text("entry_date").notNull(),
  description: text("description").notNull(),
  category: text("category"), // free text: cement, transport, food, labour…
  paymentMode: text("payment_mode"), // advances / settlements / returns: CASH, UPI, NEFT_RTGS, CHEQUE
  referenceNumber: text("reference_number"),
  status: text("status", { enum: ["ACTIVE", "REJECTED"] }).notNull().default("ACTIVE"),
  verified: integer("verified", { mode: "boolean" }).notNull().default(false),
  verifiedByUserId: text("verified_by_user_id").references(() => users.id),
  verifiedAt: text("verified_at"),
  rejectReason: text("reject_reason"),
  createdByUserId: text("created_by_user_id").references(() => users.id),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
}, (t) => [index("idx_site_entries_site").on(t.siteId), index("idx_site_entries_user").on(t.userId), index("idx_site_entries_date").on(t.entryDate)]);

// 25. Document number counters (one row per series + financial year, e.g. "INV:26-27")
export const documentSequences = sqliteTable("document_sequences", {
  key: text("key").primaryKey(),
  lastValue: integer("last_value").notNull().default(0),
});

// 26. Attachments — ONE table for every file on every document (client PO, contract,
//     drawings, site photos, vendor bills, payment proofs). Linked by entity type + id.
export const ATTACHMENT_ENTITIES = ["CLIENT", "ENQUIRY", "QUOTATION", "ORDER", "INVOICE", "PAYMENT", "PURCHASE_ORDER", "PURCHASE_BILL", "VENDOR_PAYMENT", "SITE_EXPENSE"] as const;
export const ATTACHMENT_KINDS = ["CLIENT_PO", "CONTRACT", "DRAWING", "SITE_PHOTO", "BILL", "PAYMENT_PROOF", "OTHER"] as const;
export const attachments = sqliteTable("attachments", {
  id: text("id").primaryKey(),
  entityType: text("entity_type", { enum: ATTACHMENT_ENTITIES }).notNull(),
  entityId: text("entity_id").notNull(),
  kind: text("kind", { enum: ATTACHMENT_KINDS }).notNull().default("OTHER"),
  fileName: text("file_name").notNull(),
  storage: text("storage", { enum: ["BLOB", "LOCAL"] }).notNull(),
  storageKey: text("storage_key").notNull(), // blob pathname or local path
  url: text("url").notNull(), // never handed to the browser for private blobs; use /api/admin/attachments/:id/file
  sizeBytes: integer("size_bytes"),
  mimeType: text("mime_type"),
  uploadedByUserId: text("uploaded_by_user_id").references(() => users.id),
  createdAt: text("created_at").default(sql`CURRENT_TIMESTAMP`),
}, (t) => [
  index("idx_attachments_entity").on(t.entityType, t.entityId),
]);

// 27. Fixed-window rate limiting (login attempts, public enquiry form)
export const rateLimits = sqliteTable("rate_limits", {
  key: text("key").primaryKey(),
  windowStart: integer("window_start").notNull(),
  count: integer("count").notNull().default(0),
});

// 28. Invoice item lines (what is billed on each tax invoice / proforma)
export const invoiceItems = sqliteTable("invoice_items", {
  id: text("id").primaryKey(),
  invoiceId: text("invoice_id").notNull().references(() => salesInvoices.id, { onDelete: "cascade" }),
  itemOrder: integer("item_order").notNull().default(0),
  description: text("description").notNull(),
  hsnSacCode: text("hsn_sac_code"),
  unit: text("unit"),
  quantity: real("quantity").notNull().default(1),
  unitRate: real("unit_rate").notNull(),
  amount: real("amount").notNull(),
}, (t) => [
  index("idx_invoice_items_invoice").on(t.invoiceId),
]);
