import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { jwtVerify } from "jose";
import { getJwtSecret } from "@/lib/jwtSecret";
import { canAccessPath } from "@/lib/permissions";

const COOKIE_NAME = "kg_admin_session";

// API endpoints reachable without a session
const PUBLIC_API = ["/api/admin/auth/login", "/api/admin/auth/logout"];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isApi = pathname.startsWith("/api/admin");

  if (isApi && PUBLIC_API.includes(pathname)) return NextResponse.next();

  const token = req.cookies.get(COOKIE_NAME)?.value;
  let session: { userId: string; role: string; name: string } | null = null;
  if (token) {
    try {
      const { payload } = await jwtVerify(token, getJwtSecret());
      session = payload as unknown as { userId: string; role: string; name: string };
    } catch {
      session = null;
    }
  }

  // ── API: respond with JSON, never redirects ──
  if (isApi) {
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!canAccessPath(session.role, pathname)) {
      return NextResponse.json({ error: "You do not have permission for this action." }, { status: 403 });
    }
    return NextResponse.next();
  }

  // ── Pages ──
  if (pathname === "/admin/login") {
    return session ? NextResponse.redirect(new URL("/admin/dashboard", req.url)) : NextResponse.next();
  }

  if (!session) {
    const loginUrl = new URL("/admin/login", req.url);
    loginUrl.searchParams.set("from", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (pathname === "/admin") {
    return NextResponse.redirect(new URL("/admin/dashboard", req.url));
  }

  if (!canAccessPath(session.role, pathname)) {
    return NextResponse.redirect(new URL("/admin/dashboard?error=unauthorized", req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*"],
};
