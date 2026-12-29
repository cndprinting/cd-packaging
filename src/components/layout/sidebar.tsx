"use client";

import React from "react";
import { canSeeEstimating, isEstimatingPath } from "@/lib/estimating-lab";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard, Package, ClipboardList, Calendar, Warehouse,
  FileCheck, Factory, ShieldCheck, Truck, Users, FileBarChart,
  Settings, ChevronDown, ChevronRight, Box, Shield, Calculator, Timer,
  LayoutGrid, HelpCircle, TrendingUp, UserSearch, Scissors, Megaphone, Inbox, Container } from "lucide-react";

// Proprietary sales pipeline (Benjy 6/26) — only shown to users with the
// pipelineAccess flag (Benjy/Nitay/Albert), regardless of role.
const PIPELINE_NAV = { label: "Sales Pipeline", href: "/dashboard/pipeline", icon: TrendingUp };
// Talent tracker (Benjy 7/19) — recruiting list for print/packaging sales
// hires; same owners-only gate as the pipeline.
const TALENT_NAV = { label: "Talent", href: "/dashboard/talent", icon: UserSearch };
// C&D Industries (Benjy 12/11/26): sourced items. Benjy, Nitay, Albert and Simon only.
const CDI_NAV = { label: "C&D Industries", href: "/dashboard/cd-industries", icon: Container };
const TALENT_ROLES = ["OWNER", "ADMIN"];
// Social media idea generator (Benjy 10/18) — Albert, Nitay, Simon, Benjy
// (socialAccess flag from /api/auth/session).
const SOCIAL_NAV = { label: "Social Media", href: "/dashboard/social", icon: Megaphone };
// Hidden 11/18/26 (Benjy: nobody is using it). Page still reachable by URL; flip to show again.
const SOCIAL_HIDDEN = true;
// Agent Desk removed Aug 2026 — it duplicated the pipeline. Its job (see where
// the AI agent stands on every lead) is now the "Who" filter chips on
// /dashboard/pipeline (🤖 AI working / ⏸ Needs you / 👤 Mine / ⚠ Stalled).

const internalNav = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Quote Requests", href: "/dashboard/quote-requests", icon: FileCheck },
  { label: "Quotes", href: "/dashboard/quotes", icon: Calculator },
  // FlexPack is reached from the Quotes page, alongside the Classic
  // Estimator — both are estimators, so both live in one place (Benjy 8/20).
  // Won jobs waiting to become job tickets (Benjy 11/18/26)
  { label: "CSR Job Queue", href: "/dashboard/csr-queue", icon: Inbox },
  { label: "Jobs & Job Tickets", href: "/dashboard/jobs", icon: Package },
  // { label: "Job Board", href: "/dashboard/job-board", icon: LayoutGrid }, // Archived Apr 2026 — redundant with Schedule + Production for Darrin; page still accessible by URL
  // { label: "Orders", ... } hidden 11/17/26 (Benjy): orders are plumbing behind job tickets; page still reachable by URL
  { label: "Invoices", href: "/dashboard/invoices", icon: FileBarChart },
  { label: "Schedule", href: "/dashboard/schedule", icon: Calendar },
  { label: "Inventory", href: "/dashboard/inventory", icon: Warehouse },
  // Dieline module v1 (Sep 2026): parametric tuck boxes + die-inventory check
  { label: "Dielines", href: "/dashboard/dielines", icon: Scissors },
  // Todd (Benjy 11/18/26): prototypes while quoting.
  { label: "Prototypes", href: "/dashboard/prototypes", icon: Box },
  // Proofing rebuilt as queue page (Apr 2026) — pre-press uploads → sales sends → customer approves → production alerted
  // Proofing merged into Pre-Press & Proofs (Benjy 11/17/26); /dashboard/proofing redirects
  // Pre-Press & Proofs removed 12/4/26 (demo): the CSR runs proofs on the ticket; /dashboard/prepress redirects to Jobs.
  // { label: "Production", href: "/dashboard/production", icon: Factory }, // hidden 11/18/26 (Benjy): demo-data overview, covered by Jobs + Schedule; page still reachable by URL
  // { label: "QA", href: "/dashboard/qa", icon: ShieldCheck }, // Archived — no QA process currently
  { label: "Shipping", href: "/dashboard/shipping", icon: Truck },
  // Carton shipping estimate for sales (Nitay 12/29/26)
  { label: "Shipping Estimate", href: "/dashboard/carton-shipping", icon: Calculator },
  { label: "Customers", href: "/dashboard/customers", icon: Users },
  { label: "Vendors", href: "/dashboard/vendors", icon: Warehouse },
  { label: "Purchase Orders", href: "/dashboard/purchase-orders", icon: ClipboardList }, // outside POs (Carrie 12/1/26)
  { label: "Reports", href: "/dashboard/reports", icon: FileBarChart },
  // { label: "Plant Floor", href: "/dashboard/plant-floor", icon: Timer }, // hidden 11/18/26 (Benjy): no operators on it; Schedule + Jobs cover it; page still reachable by URL
  { label: "Help Desk", href: "/dashboard/help-desk", icon: HelpCircle },
  // SQF compliance library (Lee's SQF/IT/privacy doc viewer + checklist, Jul 2026)
  { label: "Compliance", href: "/dashboard/compliance", icon: ShieldCheck },
  { label: "Security", href: "/dashboard/security", icon: Shield },
  { label: "Settings", href: "/dashboard/settings", icon: Settings },
  { label: "Admin", href: "/dashboard/admin", icon: Shield },
];

const customerNav = [
  { label: "Dashboard", href: "/portal", icon: LayoutDashboard },
  { label: "Quotes", href: "/portal/quotes", icon: Calculator },
  { label: "Orders", href: "/portal/orders", icon: ClipboardList },
  { label: "Proofs", href: "/portal/proofs", icon: FileCheck },
  { label: "Payments", href: "/portal/payments", icon: ClipboardList },
  { label: "Shipments", href: "/portal/shipments", icon: Truck },
  { label: "Documents", href: "/portal/documents", icon: FileBarChart },
  { label: "Account", href: "/portal/account", icon: Settings },
];

// Vendor portal (Benjy 6/16) — MWI/Martin: just the sourcing-request lane.
const vendorNav = [
  { label: "Sourcing Requests", href: "/portal/sourcing", icon: FileCheck },
  { label: "Account", href: "/portal/account", icon: Settings },
];

interface SidebarProps {
  isCustomer?: boolean;
  userRole?: string;
  pipelineAccess?: boolean;
  socialAccess?: boolean;
  cdiAccess?: boolean;
}

export function Sidebar({ isCustomer = false, userRole, pipelineAccess = false, socialAccess = false, cdiAccess = false }: SidebarProps) {
  // How many won jobs wait in the CSR Job Queue (or sent back to this rep).
  const [queueCount, setQueueCount] = React.useState(0);
  React.useEffect(() => {
    if (isCustomer) return;
    const get = () => fetch("/api/handoffs?count=1").then((r) => r.json()).then((d) => setQueueCount(Number(d.count) || 0)).catch(() => {});
    get(); const t = setInterval(get, 120000); return () => clearInterval(t);
  }, [isCustomer]);
  const pathname = usePathname();
  const [collapsed, setCollapsed] = React.useState(false);

  // Filter nav items by role, then drop estimating while the lab switch is on.
  const filteredNav = React.useMemo(() => {
    const byRole = navForRole();
    if (isCustomer || canSeeEstimating(userRole)) return byRole;
    return byRole.filter((item) => !isEstimatingPath(item.href));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCustomer, userRole]);

  function navForRole() {
    if (isCustomer) return userRole === "VENDOR" ? vendorNav : customerNav;
    if (!userRole) return internalNav;

    const role = userRole as import("@/lib/permissions").AppRole;

    // Full access roles see everything — check first
    const fullAccessRoles = ["OWNER", "GM", "ADMIN", "PRODUCTION_MANAGER", "SENIOR_PLANT_MANAGER", "ACCOUNTING"];
    if (fullAccessRoles.includes(role)) return internalNav;

    // Estimator sees everything except dashboard and invoices
    if (role === "ESTIMATOR") {
      return internalNav.filter(item => item.href !== "/dashboard" && item.href !== "/dashboard/invoices");
    }

    // Operator only sees Plant Floor + Security (everyone needs 2FA setup)
    if (role === "OPERATOR") return internalNav.filter(item => item.href === "/dashboard/plant-floor" || item.href === "/dashboard/security");

    // Shipping sees Shipping + job tickets (to look a job up, Shayla 12/7/26) + Settings + Security
    if (role === "SHIPPING") return internalNav.filter(item => item.href === "/dashboard/shipping" || item.href === "/dashboard/jobs" || item.href === "/dashboard/settings" || item.href === "/dashboard/security");

    // Finishing Manager (Todd Pemberton, Benjy 11/18): prototypes, plus the die
    // tools and the plant views he works alongside.
    if (role === "FINISHING_MANAGER") {
      const allowed = ["/dashboard/prototypes", "/dashboard/dielines", "/dashboard/production", "/dashboard/schedule", "/dashboard/plant-floor", "/dashboard/security", "/dashboard/settings"];
      return allowed.map((h) => internalNav.find((i) => i.href === h)).filter(Boolean) as typeof internalNav;
    }

    // Digital Press (Randy Schulz) — quoting + job tickets + the pre-press/
    // production floor he runs. No financials, customers, vendors, or admin.
    if (role === "DIGITAL_PRESS") {
      const allowed = [
        "/dashboard/quote-requests",
        "/dashboard/quotes",
        "/dashboard/jobs",
        "/dashboard/schedule",
        "/dashboard/production",
        "/dashboard/plant-floor",
        "/dashboard/shipping",
        "/dashboard/security", // 2FA setup
        "/dashboard/settings",
      ];
      return internalNav.filter(item => allowed.includes(item.href));
    }

    // CSRs and Sales Reps — limited view, no estimating data
    // Pre-press (Mike Metroka) sees everything the CSRs see (Benjy 11/23/26).
    if (role === "CSR" || role === "SALES_REP" || role === "SALES_MANAGER" || role === "PREPRESS_MANAGER") {
      return [
        { label: "Quote Requests", href: "/dashboard/quote-requests", icon: FileCheck },
        { label: "My Quotes", href: "/dashboard/my-quotes", icon: Calculator },
        { label: "CSR Job Queue", href: "/dashboard/csr-queue", icon: Inbox },
        { label: "Jobs & Job Tickets", href: "/dashboard/jobs", icon: Package },
        { label: "Purchase Orders", href: "/dashboard/purchase-orders", icon: ClipboardList }, // Carrie 12/1/26
        // Sales asks Todd for prototypes while quoting (Benjy 11/18).
        { label: "Prototypes", href: "/dashboard/prototypes", icon: Box },
        { label: "Customers", href: "/dashboard/customers", icon: Users },
        { label: "Shipping", href: "/dashboard/shipping", icon: Truck },
        { label: "Shipping Estimate", href: "/dashboard/carton-shipping", icon: Calculator }, // Nitay 12/29/26
        // Compliance library visible to sales — Lee Zerfass (SALES_REP) owns it
        { label: "Compliance", href: "/dashboard/compliance", icon: ShieldCheck },
        { label: "Security", href: "/dashboard/security", icon: Shield },
        { label: "Settings", href: "/dashboard/settings", icon: Settings },
      ];
    }

    // Default: show everything (safety fallback)
    return internalNav;
  }

  // Inject the proprietary pipeline link for flagged internal users only.
  const pipelineNav = React.useMemo(() => {
    const showSocial = socialAccess && !SOCIAL_HIDDEN;
    if (isCustomer || (!pipelineAccess && !showSocial)) return filteredNav;
    const next = [...filteredNav];
    if (!pipelineAccess) {
      if (showSocial && !next.some((i) => i.href === SOCIAL_NAV.href)) { const q = next.findIndex((i) => i.href === "/dashboard/quotes"); next.splice(q >= 0 ? q + 1 : 1, 0, SOCIAL_NAV); }
      return next;
    }
    if (next.some((i) => i.href === PIPELINE_NAV.href)) return next;
    const at = next.findIndex((i) => i.href === "/dashboard/quotes");
    next.splice(at >= 0 ? at + 1 : 1, 0, PIPELINE_NAV);
    const pi = next.findIndex((i) => i.href === PIPELINE_NAV.href);
    // Talent is the recruiting/poach list — owners+admin only, NOT everyone
    // with funnel access (Shimmie Jacoby onboarding, Benjy 8/4).
    if (TALENT_ROLES.includes(userRole || "") && !next.some((i) => i.href === TALENT_NAV.href)) next.splice(pi + 1, 0, TALENT_NAV);
    if (showSocial && !next.some((i) => i.href === SOCIAL_NAV.href)) next.splice(pi + 1, 0, SOCIAL_NAV);
    return next;
  }, [filteredNav, isCustomer, pipelineAccess, socialAccess, userRole]);
  const nav = React.useMemo(() => {
    if (isCustomer || !cdiAccess) return pipelineNav;
    const next = [...pipelineNav];
    const after = Math.max(next.findIndex((i) => i.href === PIPELINE_NAV.href), next.findIndex((i) => i.href === TALENT_NAV.href));
    next.splice(after >= 0 ? after + 1 : 1, 0, CDI_NAV);
    return next;
  }, [pipelineNav, isCustomer, cdiAccess]);

  return (
    <aside className={cn("flex flex-col bg-white border-r border-gray-200 transition-all duration-200 h-full", collapsed ? "w-16" : "w-60")}>
      {/* Logo */}
      <div className="flex items-center gap-3 px-4 h-16 border-b border-gray-200 shrink-0">
        <img src="/logo-icon.svg" alt="C&D" className="h-9 w-9 shrink-0" />
        {!collapsed && (
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-900 truncate">C&D Packaging</p>
            <p className="text-xs text-gray-500 truncate">{isCustomer ? (userRole === "VENDOR" ? "Vendor Portal" : "Customer Portal") : "Godzilla"}</p>
          </div>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-1">
        {nav.map((item) => {
          const active = item.href === "/dashboard" || item.href === "/portal"
            ? pathname === item.href
            : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors",
                active ? "bg-brand-50 text-brand-700 font-medium" : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
              )}
              title={collapsed ? item.label : undefined}
            >
              <item.icon className={cn("h-5 w-5 shrink-0", active ? "text-brand-600" : "text-gray-400")} />
              {!collapsed && <span className="truncate">{item.label}</span>}
              {!collapsed && item.href === "/dashboard/csr-queue" && queueCount > 0 && <span className="ml-auto rounded-full bg-brand-600 px-1.5 text-[10px] font-semibold text-white">{queueCount}</span>}
            </Link>
          );
        })}
      </nav>

      {/* Collapse */}
      <button
        onClick={() => setCollapsed(!collapsed)}
        className="flex items-center justify-center h-10 border-t border-gray-200 text-gray-400 hover:text-gray-600 hover:bg-gray-50 transition-colors"
      >
        {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4 rotate-90" />}
      </button>
    </aside>
  );
}
