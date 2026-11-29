/**
 * Edge-safe JWT secret loader. In production a missing ADMIN_JWT_SECRET is a hard error,
 * never a silent fallback (a known fallback would let anyone forge an admin session).
 */
let cached: Uint8Array | null = null;

export function getJwtSecret(): Uint8Array {
  if (cached) return cached;
  const secret = process.env.ADMIN_JWT_SECRET;
  if (!secret || secret.length < 32) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("ADMIN_JWT_SECRET must be set (32+ characters) in production.");
    }
    console.warn("[auth] ADMIN_JWT_SECRET missing/short — using an insecure development secret.");
    cached = new TextEncoder().encode("dev-only-insecure-secret-change-me-0000000000");
    return cached;
  }
  cached = new TextEncoder().encode(secret);
  return cached;
}
