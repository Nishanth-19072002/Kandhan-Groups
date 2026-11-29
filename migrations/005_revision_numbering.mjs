export const id = "005_revision_numbering";
export const description = "Original quotation = revision 0 (shown as just the number); revisions become R1, R2…";

export async function up(client, h) {
  const has0 = await h.all("SELECT 1 FROM quotation_revisions WHERE revision_number = 0 LIMIT 1");
  if (has0.length) return h.log("already 0-based");
  // Two steps so the (quotation_id, revision_number) unique index never collides mid-update
  await client.batch(
    [
      "UPDATE quotation_revisions SET revision_number = -revision_number",
      "UPDATE quotation_revisions SET revision_number = (-revision_number) - 1",
      "UPDATE quotations SET current_revision = current_revision - 1 WHERE current_revision > 0",
    ],
    "write"
  );
  const n = await h.all("SELECT count(*) n FROM quotation_revisions");
  h.log(`renumbered ${n[0].n} revision(s): original → 0, then R1, R2…`);
}
