# Kandhan Groups — Website & Business Suite

One Next.js 15 app with two halves:

| Part | Path | What it is |
|---|---|---|
| Marketing site | `/` | Landing page, 3D hero, enquiry widget → saves the enquiry into the CRM + email/WhatsApp alert |
| Business suite | `/admin` | Clients → Enquiries → Quotations → Work Orders → Invoices → Payments, site purchases, GST, files |

Stack: Next.js 15 (App Router) · React 19 · Tailwind v4 · Drizzle ORM · Turso/libSQL · Vercel (Mumbai `bom1`) · Vercel Blob (private files).

---

## The business flow (and how the data is linked)

```
Client (KG/C/0001)
 └─ Enquiry (KG/ENQ/26-27/001) ── follow-ups (can be about the enquiry, a quote, the WO or an invoice)
     └─ Quotation (KG/Q/26-27/001)
         └─ Revisions R1, R2, R3 … (frozen history; the current one is what the client sees)
             └─ Confirm ──► Work Order (KG/WO/26-27/001)  ◄── client PO / contract / drawings uploaded here
                              ├─ Proforma (KG/PI/26-27/001)   advance demand, not a GST supply
                              ├─ Tax invoices (KG/INV/26-27/001) ── payments (receipts)
                              └─ Site purchase bills (vendor bills, ITC)
```

Rules enforced by the API (not just the UI):

- **Every quotation belongs to an enquiry.** A "direct" quote opens an enquiry automatically, so history is never broken.
- **Every new invoice belongs to a work order.** The client and quotation on an invoice are copied from the work order, never typed in.
- **A confirmed quotation is locked.** Confirming twice still creates one work order (unique index + transaction).
- **No over-billing.** Tax invoices on a work order can't exceed its ex-GST value.
- **Issued tax invoices are cancelled, never deleted** (GST record keeping). Cancelled numbers are never reused.
- **One client per phone number.** Phones are stored in one format (`+916363902388`), so the same person is never saved twice.
- **An enquiry with quotations can't be deleted** (mark it LOST instead).

**One chain of links, nothing stored twice:** a quotation stores only its `enquiry_id`; a work order stores only its `quotation_id` (+ the exact confirmed version). The client is always reached through the chain (work order → quotation → enquiry → client). Invoices keep the client as the billed party for GST records.

**Project file** (`/admin/file?type=ORDER&id=…`) — open from any enquiry, quotation, work order or invoice row. It shows the whole chain: client, follow-ups, every quotation and revision, the work order with its client PO, invoices with payments, site purchases, all files, the money summary (contract / invoiced / received / outstanding / margin) and the activity log.

### Numbering
`{PREFIX}/{TYPE}/{FY}/{NNN}`, e.g. `KG/INV/26-27/001` (≤ 16 characters, the GST limit). One gap-free counter per document type per Indian financial year (April–March), allocated inside the same transaction as the insert. The prefix is set in **Company Settings**. Old numbers like `KG-INV-2026-001` stay as they are.

### Money & GST
- All maths in integer paise (`lib/tax.ts`), shared by the server and the on-screen previews.
- CGST+SGST vs IGST is decided by comparing the company and client/vendor GSTIN state codes.
- GST set-off follows the statutory order (IGST credit → IGST, CGST, SGST; CGST ↛ SGST).
- Proformas and cancelled invoices are excluded from GSTR-1 totals.

### Files (attachments)
One `attachments` table for every file on every document (`CLIENT_PO`, `CONTRACT`, `DRAWING`, `SITE_PHOTO`, `BILL`, `PAYMENT_PROOF`, `OTHER`).
- **Production:** the browser uploads straight to a **private** Vercel Blob store using a one-file, 10-minute token (no 4.5 MB limit; max 20 MB; PDF/images/Office). Files are only served through `/api/admin/attachments/:id/file` to signed-in staff.
- **Development:** without `BLOB_READ_WRITE_TOKEN`, files go to `public/uploads/` (git-ignored).

### Roles
Defined once in `lib/permissions.ts` and enforced in middleware (pages **and** `/api/admin/*`) and inside handlers.

| | Super Admin | Accountant | Site Engineer |
|---|:-:|:-:|:-:|
| Clients, enquiries, quotations, work orders, purchases, files | ✓ | ✓ | ✓ |
| Confirm quotation / issue work order | ✓ | ✓ | |
| Invoices, payments, GST | ✓ | ✓ | |
| Verify / delete purchase bills | ✓ | ✓ | |
| Delete clients / work orders, bank accounts, users, settings, backups | ✓ | | |

---

## Code layout

```
app/api/admin/*        thin route handlers (auth + validation via lib/server/api.ts → handler())
lib/server/services/*  business logic, each write in one DB transaction
lib/server/sequences.ts gap-free document numbers
lib/tax.ts             GST / money maths       lib/phone.ts  phone format
lib/permissions.ts     role rules              lib/format.ts ₹ formatting
lib/db/schema.ts       Drizzle schema          migrations/   versioned DB migrations
components/admin/AttachmentsPanel.tsx  upload/view files on any document
```

---

## Setup

```bash
npm install
cp .env.example .env.local   # fill in values
npm run db:migrate           # brings the local kandhan_dev.db up to date
npm run dev
```

`npm run dev` compiles each page the first time you open it (1–8 s on a laptop). To see real speed locally, use `npm run preview` (production build: pages ~40–70 ms).

> ⚠️ If `.env.local` has `TURSO_DATABASE_URL`, `npm run dev` uses the **production** database. Keep it commented out for local work; `npm run db:migrate:prod` reads `PROD_TURSO_DATABASE_URL` / `PROD_TURSO_AUTH_TOKEN` instead.

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `ADMIN_JWT_SECRET` | **yes (prod)** | 32+ random chars; signs admin sessions. Admin login is disabled in production without it. |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | prod | Turso database |
| `BLOB_READ_WRITE_TOKEN` | prod | Added automatically when you connect a **private** Vercel Blob store to the project |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `ENQUIRY_TO_EMAIL` | optional | Website enquiry e-mails |
| `WHATSAPP_PHONE`, `CALLMEBOT_APIKEY` | optional | Website enquiry WhatsApp alerts |

## Database migrations

Migrations live in `migrations/NNN_name.mjs` and are recorded in the `schema_migrations` table. Every migration is idempotent.

```bash
npm run db:migrate:status      # what is applied / pending (local)
npm run db:migrate             # local
npm run db:migrate:prod        # production — BEFORE deploying new code ("expand" steps only add things)
npm run db:migrate:prod:post   # production — AFTER the new code is live ("contract" steps remove old columns)
```

## Deploying a release

Pushing to `main` deploys to production. **The Vercel build runs pending database migrations automatically** (`npm run build` = `node scripts/migrate.mjs --ci && next build`):
- only on **production** deploys (preview/branch deploys and local builds skip it);
- only steps not yet applied run, so normal deploys add ~1 second;
- if a migration fails, the build fails and the current live site keeps running.

Clean-up ("post-deploy") steps are never run automatically — when a release has one, run `npm run db:migrate:prod:post` after the deploy is live.
Before a release with a big migration, download a backup first (Admin → Laptop DB Backup).

## Backups
**Admin → Laptop DB Backup**: a restorable `.sql` dump of the live database (open with DB Browser for SQLite → *Import → Database from SQL file*) and a JSON export of every table. Uploaded files stay in Vercel Blob (listed in the `attachments` table).
