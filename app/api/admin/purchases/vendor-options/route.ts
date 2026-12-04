import { handler, parseBody } from "@/lib/server/api";
import { createVendor, vendorOptions, vendorSchema } from "@/lib/server/services/purchases";

/** Vendors for pickers (everyone) and quick "Add new vendor". */
export const GET = handler({}, async () => ({ vendors: await vendorOptions() }));
export const POST = handler({}, async ({ req, user }) => createVendor(user, await parseBody(req, vendorSchema)));
