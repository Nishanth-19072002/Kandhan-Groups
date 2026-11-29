export const id = "003_cleanup_after_deploy";
export const description = "Remove columns/tables replaced in 002 (run only after the new code is live)";
export const postDeploy = true;

export async function up(client, h) {
  // Files now live in `attachments`
  await h.dropColumn("order_confirmations", "signed_contract_url");
  if (await h.tableExists("bill_attachments")) {
    const notMoved = await h.all(`SELECT count(*) n FROM bill_attachments ba WHERE NOT EXISTS
      (SELECT 1 FROM attachments a WHERE a.entity_type='PURCHASE_BILL' AND a.entity_id = ba.purchase_bill_id AND a.url = ba.file_url)`);
    if (Number(notMoved[0].n) > 0) throw new Error("bill_attachments has rows not copied to attachments — run 002 again first");
    await h.run("DROP TABLE bill_attachments");
    h.log("- bill_attachments dropped");
  }

  // Bank details now live only in company_bank_accounts
  for (const col of ["bank_name", "account_number", "ifsc_code", "branch"]) await h.dropColumn("company_settings", col);

  // Proformas are rows in sales_invoices (invoice_type = 'PROFORMA'); the separate table was never used
  if (await h.tableExists("proforma_invoices")) {
    const n = Number((await h.all("SELECT count(*) n FROM proforma_invoices"))[0].n);
    if (n === 0) {
      await h.run("DROP TABLE proforma_invoices");
      h.log("- proforma_invoices dropped (was empty)");
    } else {
      h.log(`! proforma_invoices kept — it has ${n} rows; review before removing`);
    }
  }
}
