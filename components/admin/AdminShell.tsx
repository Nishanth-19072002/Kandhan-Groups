"use client";

import { ReactNode, useState } from "react";
import { canAccessPath } from "@/lib/permissions";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  Contact,
  BookUser,
  FileSpreadsheet,
  FileCheck2,
  Receipt,
  Wallet,
  ShoppingCart,
  HardHat,
  BadgeCheck,
  ClipboardList,
  Banknote,
  Truck,
  Calculator,
  Database,
  ShieldCheck,
  Settings,
  Menu,
  ExternalLink,
} from "lucide-react";

interface AdminShellProps {
  user: {
    id: string;
    name: string;
    email: string;
    role: "SUPER_ADMIN" | "SITE_ENGINEER" | "ACCOUNTANT";
  } | null;
  children: ReactNode;
}

export default function AdminShell({ user, children }: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // If on login page, render children without sidebar shell
  if (pathname === "/admin/login") {
    return <>{children}</>;
  }

  // Fallback if not authenticated yet (middleware should handle this, but for SSR safety)
  if (!user) {
    return <>{children}</>;
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch("/api/admin/auth/logout", { method: "POST" });
      router.push("/admin/login");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  }

  // Role badges & styling
  const roleStyles = {
    SUPER_ADMIN: {
      label: "Super Admin",
      badgeClass: "bg-amber-500/20 text-amber-300 border-amber-500/30",
      accent: "text-amber-500",
    },
    SITE_ENGINEER: {
      label: "Site Engineer",
      badgeClass: "bg-blue-500/20 text-blue-300 border-blue-500/30",
      accent: "text-blue-400",
    },
    ACCOUNTANT: {
      label: "Accountant",
      badgeClass: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
      accent: "text-emerald-400",
    },
  }[user.role];

  // Menu by module: Sales, Purchases, Accounts, Contacts (kept on its own), Admin
  const can = (path: string) => canAccessPath(user.role, path);
  const isAdmin = user.role === "SUPER_ADMIN";
  type NavItem = { label: string; href: string; icon: typeof LayoutDashboard; visible: boolean; soon?: boolean };
  const navSections: { title: string | null; items: NavItem[] }[] = [
    { title: null, items: [{ label: "Dashboard", href: "/admin/dashboard", icon: LayoutDashboard, visible: true }] },
    {
      title: "Sales",
      items: [
        { label: "Clients", href: "/admin/clients", icon: Contact, visible: true },
        { label: "Enquiries", href: "/admin/enquiries", icon: Users, visible: true },
        { label: "Quotations", href: "/admin/quotations", icon: FileSpreadsheet, visible: true },
        { label: "Sales Orders", href: "/admin/orders", icon: FileCheck2, visible: true },
        { label: "Confirmed Orders", href: "/admin/orders/confirmed", icon: BadgeCheck, visible: true },
        { label: "Tax Invoices", href: "/admin/invoices", icon: Receipt, visible: can("/admin/invoices") },
        { label: "Payments Received", href: "/admin/payments", icon: Wallet, visible: can("/admin/payments") },
      ],
    },
    {
      title: "Purchases",
      items: [
        { label: "Purchase Orders", href: "/admin/purchases/orders", icon: ClipboardList, visible: true },
        { label: "Bills", href: "/admin/purchases/bills", icon: ShoppingCart, visible: true },
        { label: "Vendor Payments", href: "/admin/purchases/payments", icon: Banknote, visible: can("/admin/purchases/payments") },
        { label: "Vendors", href: "/admin/purchases/vendors", icon: Truck, visible: can("/admin/purchases/vendors") },
        { label: "Site Expenses", href: "/admin/site-expenses", icon: HardHat, visible: true },
      ],
    },
    {
      title: "Accounts",
      items: [{ label: "GST", href: "/admin/gst", icon: Calculator, visible: can("/admin/gst") }],
    },
    {
      title: "Contacts",
      items: [{ label: "Contacts Book", href: "/admin/contacts", icon: BookUser, visible: true }],
    },
    {
      title: "Admin",
      items: [
        { label: "Company Settings", href: "/admin/settings", icon: Settings, visible: isAdmin },
        { label: "Team & Staff", href: "/admin/users", icon: ShieldCheck, visible: isAdmin },
        { label: "Database Backup", href: "/admin/backups", icon: Database, visible: isAdmin },
      ],
    },
  ];
  // Highlight the most specific menu item (e.g. Confirmed Orders, not Sales Orders, on /admin/orders/confirmed)
  const activeHref = navSections
    .flatMap((sec) => sec.items)
    .filter((i) => !i.soon && (pathname === i.href || pathname.startsWith(i.href + "/")))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <div className="h-screen w-full overflow-hidden bg-[#0B192C] text-slate-900 flex flex-col md:flex-row">
      {/* Mobile Top Header (Navy) */}
      <div className="md:hidden flex items-center justify-between px-4 py-3 bg-[#0B192C] text-white border-b border-slate-800 shrink-0 z-50">
        <div className="flex items-center gap-2.5">
          <Image
            src="/logo.png"
            alt="Kandhan Groups Logo"
            width={36}
            height={36}
            className="w-9 h-9 rounded-xl object-contain bg-[#070b14] ring-1 ring-amber-400/50 p-0.5 shadow-sm"
          />
          <div>
            <div className="font-bold text-sm text-white">Kandhan Groups</div>
            <div className="text-[10px] text-amber-400 font-semibold tracking-wider uppercase">Business Suite</div>
          </div>
        </div>
        <button
          suppressHydrationWarning
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="p-2 rounded-lg bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
          aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
        >
          {mobileMenuOpen ? "Close" : "Menu"}
        </button>
      </div>

      {/* Mobile Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs z-40 md:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar Navigation: Permanent Full Height Column (Zero White Gap) */}
      <aside
        className={`fixed md:static inset-y-0 left-0 h-full w-[85vw] max-w-xs md:w-64 shrink-0 bg-[#0B192C] border-r border-slate-800 flex flex-col z-50 transition-transform duration-200 shadow-2xl md:shadow-none ${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
        }`}
      >
        {/* Brand Header */}
        <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between shrink-0">
          <Link href="/admin/dashboard" className="flex items-center gap-3">
            <Image
              src="/logo.png"
              alt="Kandhan Groups Logo"
              width={44}
              height={44}
              className="w-11 h-11 rounded-xl object-contain bg-[#070b14] ring-1 ring-amber-400/50 p-1 shadow-md shadow-amber-500/20"
            />
            <div>
              <div className="font-extrabold text-sm tracking-wide text-white">Kandhan Groups</div>
              <div className="text-[10px] uppercase tracking-wider text-amber-400 font-bold">
                ERP & Business Suite
              </div>
            </div>
          </Link>
          <button
            suppressHydrationWarning
            onClick={() => setMobileMenuOpen(false)}
            className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-white"
          >
          Close</button>
        </div>

        {/* User Card */}
        <div className="p-3 mx-3 my-2.5 rounded-xl bg-slate-900/90 border border-slate-800 shrink-0">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-bold text-white truncate">{user.name}</span>
            <span
              className={`text-[9px] uppercase tracking-wider font-extrabold px-2 py-0.5 rounded-full border ${roleStyles.badgeClass}`}
            >
              {roleStyles.label}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 truncate font-medium">{user.email}</p>
        </div>

        {/* Navigation Links - min-h-0 allows proper scrolling without cutting off bottom links */}
        <nav className="flex-1 min-h-0 px-3 py-2 overflow-y-auto">
          {navSections.map((sec) => {
            const items = sec.items.filter((i) => i.visible);
            if (!items.length) return null;
            return (
              <div key={sec.title || "top"} className={sec.title ? "pt-3" : ""}>
                {sec.title && <div className="px-3.5 pb-1 text-[10px] font-extrabold uppercase tracking-widest text-slate-500">{sec.title}</div>}
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    if (item.soon) {
                      return (
                        <div key={item.href} className="flex items-center gap-3 px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 cursor-default">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span>{item.label}</span>
                          <span className="ml-auto text-[9px] uppercase tracking-wider">Coming</span>
                        </div>
                      );
                    }
                    const isActive = item.href === activeHref;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setMobileMenuOpen(false)}
                        className={`flex items-center gap-3 px-3.5 py-2 rounded-xl text-xs font-semibold transition ${
                          isActive
                            ? "bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 font-extrabold shadow-md shadow-amber-500/25"
                            : "text-slate-300 hover:text-white hover:bg-slate-800/60"
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Sidebar Footer */}
        <div className="p-3 border-t border-slate-800 space-y-2 shrink-0 bg-[#0B192C]">
          <a
            href="/"
            target="_blank"
            className="flex items-center justify-between px-3.5 py-2 rounded-xl text-xs text-slate-300 hover:text-amber-400 hover:bg-slate-800/60 transition"
          >
            <span className="flex items-center gap-2 font-medium">
              <ExternalLink className="w-3.5 h-3.5" />
              Public Website
            </span>
            <span className="text-[10px] text-amber-400 font-bold">Live</span>
          </a>

          <button
            suppressHydrationWarning
            onClick={handleLogout}
            disabled={loggingOut}
            className="w-full flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold text-rose-400 hover:bg-rose-500/15 hover:text-rose-300 transition cursor-pointer"
          >
            <span>{loggingOut ? "Signing out..." : "Sign Out"}</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area (Independent scroll pane with clean white canvas) */}
      <main className="flex-1 min-w-0 h-full overflow-y-auto overflow-x-hidden bg-[#f8fafc] flex flex-col">
        {/* Top Header (Clean White + Navy text + Gold badge) */}
        <header className="hidden md:flex items-center justify-between px-8 py-4 bg-white border-b border-slate-200/90 shadow-xs sticky top-0 z-30 shrink-0">
          <div className="flex items-center gap-3">
            <span className="text-xs uppercase tracking-widest text-slate-600 font-bold">
              Kandhan Groups Digital Management
            </span>
            <span className="text-slate-300">•</span>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
              {roleStyles.label} Portal
            </span>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right">
              <div className="text-xs font-extrabold text-slate-900">{user.name}</div>
              <div className="text-[10px] text-slate-500 font-medium">{user.email}</div>
            </div>
            <button
              suppressHydrationWarning
              onClick={handleLogout}
              className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-rose-600 transition text-xs flex items-center gap-1.5 cursor-pointer"
              title="Sign Out"
            >
            Sign out</button>
          </div>
        </header>

        {/* Page Content */}
        <div className="flex-1 p-4 md:p-8 max-w-7xl w-full mx-auto">{children}</div>
      </main>
    </div>
  );
}
