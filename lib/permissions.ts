/**
 * Single source of truth for role-based access.
 * Edge-safe (no DB / Node imports) so middleware, API routes and the UI can all use it.
 */

export const ROLES = ["SUPER_ADMIN", "SITE_ENGINEER", "ACCOUNTANT"] as const;
export type UserRole = (typeof ROLES)[number];

export const ADMIN_ONLY: UserRole[] = ["SUPER_ADMIN"];
export const FINANCE: UserRole[] = ["SUPER_ADMIN", "ACCOUNTANT"];
export const ALL_ROLES: UserRole[] = [...ROLES];

/** Fine-grained actions checked inside API handlers. */
export const PERMISSIONS = {
  "clients.delete": ADMIN_ONLY,
  "quotes.confirm": FINANCE,
  "quotes.delete": FINANCE,
  "orders.delete": ADMIN_ONLY,
  "invoices.write": FINANCE,
  "invoices.cancel": FINANCE,
  "payments.write": FINANCE,
  "purchases.verify": FINANCE,
  "purchases.cancel": FINANCE,
  "siteExpenses.manage": FINANCE,
  "banks.write": ADMIN_ONLY,
  "gst.access": FINANCE,
  "settings.access": ADMIN_ONLY,
  "users.manage": ADMIN_ONLY,
  "backups.access": ADMIN_ONLY,
} as const satisfies Record<string, UserRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: string | undefined | null, permission: Permission): boolean {
  if (!role) return false;
  return (PERMISSIONS[permission] as readonly string[]).includes(role);
}

/**
 * Path-prefix rules for admin pages AND admin API routes.
 * First matching prefix wins; anything not listed is open to every logged-in role.
 */
const PATH_RULES: { prefix: string; roles: UserRole[] }[] = [
  { prefix: "/admin/users", roles: ADMIN_ONLY },
  { prefix: "/admin/backups", roles: ADMIN_ONLY },
  { prefix: "/admin/settings", roles: ADMIN_ONLY },
  { prefix: "/admin/gst", roles: FINANCE },
  { prefix: "/admin/invoices", roles: FINANCE },
  { prefix: "/admin/payments", roles: FINANCE },
  { prefix: "/admin/purchases/payments", roles: FINANCE },
  { prefix: "/admin/purchases/vendors", roles: FINANCE },
  { prefix: "/api/admin/users", roles: ADMIN_ONLY },
  { prefix: "/api/admin/backups", roles: ADMIN_ONLY },
  { prefix: "/api/admin/settings", roles: ADMIN_ONLY },
  { prefix: "/api/admin/gst", roles: FINANCE },
  { prefix: "/api/admin/invoices", roles: FINANCE },
  { prefix: "/api/admin/payments", roles: FINANCE },
  { prefix: "/api/admin/purchases/payments", roles: FINANCE },
  { prefix: "/api/admin/purchases/vendors", roles: FINANCE },
  { prefix: "/api/admin/purchases/site", roles: FINANCE },
];

export function canAccessPath(role: string | undefined | null, pathname: string): boolean {
  if (!role) return false;
  const rule = PATH_RULES.find((r) => pathname === r.prefix || pathname.startsWith(r.prefix + "/"));
  return rule ? (rule.roles as string[]).includes(role) : true;
}
