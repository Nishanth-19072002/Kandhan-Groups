import { z } from "zod";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { enquiries, followups, users } from "@/lib/db/schema";
import { badRequest, handler, newId, notFound, parseBody } from "@/lib/server/api";
import { todayIST } from "@/lib/server/sequences";
import { resolveEnquiryOf } from "@/lib/server/services/projectFile";

type P = { id: string };

export const GET = handler<P>({}, async ({ params }) => {
  const list = await db
    .select({
      id: followups.id,
      channel: followups.channel,
      notes: followups.notes,
      followupDate: followups.followupDate,
      nextReminderDate: followups.nextReminderDate,
      entityType: followups.entityType,
      entityId: followups.entityId,
      createdAt: followups.createdAt,
      userId: users.id,
      userName: users.name,
      userRole: users.role,
    })
    .from(followups)
    .innerJoin(users, eq(followups.userId, users.id))
    .where(eq(followups.enquiryId, params.id))
    .orderBy(desc(followups.followupDate), desc(followups.createdAt), desc(sql`${followups}.rowid`));
  return { followups: list };
});

const schema = z.object({
  channel: z.enum(["PHONE_CALL", "WHATSAPP", "SITE_MEETING", "OFFICE_VISIT"]).optional().default("PHONE_CALL"), // kept for old data; not asked in the UI
  notes: z.string().trim().min(1, "Notes are required").max(5000),
  followupDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  nextReminderDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal("")),
  // Optional: which document in this enquiry the follow-up is about
  entityType: z.enum(["ENQUIRY", "QUOTATION", "ORDER", "INVOICE"]).optional().nullable(),
  entityId: z.string().optional().nullable(),
});

export const POST = handler<P>({}, async ({ req, user, params }) => {
  const b = await parseBody(req, schema);
  const [enq] = await db.select({ id: enquiries.id }).from(enquiries).where(eq(enquiries.id, params.id));
  if (!enq) throw notFound("Enquiry");

  const entityType = b.entityType || "ENQUIRY";
  const entityId = entityType === "ENQUIRY" ? params.id : b.entityId;
  if (!entityId) throw badRequest("entityId is required for a document follow-up");
  if (entityType !== "ENQUIRY") {
    const owner = await resolveEnquiryOf(entityType, entityId);
    if (owner !== params.id) throw badRequest("That document does not belong to this enquiry.");
  }

  const id = newId("fu");
  await db.insert(followups).values({
    id,
    enquiryId: params.id,
    entityType,
    entityId,
    userId: user.id,
    channel: b.channel,
    notes: b.notes,
    followupDate: b.followupDate || todayIST(),
    nextReminderDate: b.nextReminderDate || null,
  });
  return { success: true, followupId: id };
});
