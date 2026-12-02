import { NextResponse } from "next/server";
import { ZodError, type ZodTypeAny, type output } from "zod";
import { getAuthenticatedUser } from "@/lib/auth";
import { can, type Permission } from "@/lib/permissions";

export type AuthUser = NonNullable<Awaited<ReturnType<typeof getAuthenticatedUser>>>;

/** Throw inside a handler to return a clean JSON error with a status code. */
export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const notFound = (what = "Record") => new ApiError(404, `${what} not found`);
export const badRequest = (msg: string) => new ApiError(400, msg);

type Ctx<P> = { req: Request; user: AuthUser; params: P };

/**
 * Wraps an App Router handler with: authentication, optional permission check,
 * consistent JSON errors (ApiError / ZodError / unexpected) and plain-object responses.
 */
export function handler<P = Record<string, string>>(
  opts: { permission?: Permission },
  fn: (ctx: Ctx<P>) => Promise<unknown>
) {
  return async (req: Request, routeCtx: { params: Promise<P> }) => {
    try {
      const user = await getAuthenticatedUser();
      if (!user) throw new ApiError(401, "Unauthorized");
      if (opts.permission && !can(user.role, opts.permission)) {
        throw new ApiError(403, "You do not have permission for this action.");
      }
      const params = (routeCtx?.params ? await routeCtx.params : {}) as P;
      const result = await fn({ req, user, params });
      return result instanceof Response ? result : NextResponse.json(result ?? { success: true });
    } catch (err) {
      return toErrorResponse(err);
    }
  };
}

export function toErrorResponse(err: unknown) {
  if (err instanceof ApiError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  if (err instanceof ZodError) {
    const first = err.issues[0];
    const field = first?.path.join(".");
    return NextResponse.json(
      { error: field ? `${field}: ${first.message}` : first?.message || "Invalid input", issues: err.issues },
      { status: 400 }
    );
  }
  // Database rule hit by two saves at the same moment (e.g. a second invoice for one sales order)
  const msg = String((err as { message?: string; cause?: { message?: string } })?.cause?.message || (err as Error)?.message || "");
  if (msg.includes("UNIQUE constraint failed: sales_invoices.order_confirmation_id")) {
    return NextResponse.json({ error: "This sales order is already invoiced. Open that invoice instead." }, { status: 409 });
  }
  console.error("[api] Unexpected error:", err);
  return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}

/** Parse and validate a JSON request body. */
export async function parseBody<S extends ZodTypeAny>(req: Request, schema: S): Promise<output<S>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw badRequest("Request body must be valid JSON");
  }
  return schema.parse(raw);
}

export const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

export const nowIso = () => new Date().toISOString();
