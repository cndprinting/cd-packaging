// Role-based permissions for Godzilla
// Controls page visibility and action permissions per role

export type AppRole = "OWNER" | "GM" | "ADMIN" | "PRODUCTION_MANAGER" | "SENIOR_PLANT_MANAGER" | "ACCOUNTING" | "ESTIMATOR" | "PREPRESS_MANAGER" | "DIGITAL_PRESS" | "CSR" | "SALES_REP" | "SALES_MANAGER" | "SHIPPING" | "FINISHING_MANAGER" | "OPERATOR" | "CUSTOMER";

// Full access roles — can see and do everything
const FULL_ACCESS: AppRole[] = ["OWNER", "GM", "ADMIN", "PRODUCTION_MANAGER", "SENIOR_PLANT_MANAGER", "ACCOUNTING"];

// Pages each role can access
export const PAGE_ACCESS: Record<string, AppRole[]> = {
  "/dashboard":           [...FULL_ACCESS, "CSR"],
  "/dashboard/quotes":    [...FULL_ACCESS, "CSR", "SALES_REP", "SALES_MANAGER", "DIGITAL_PRESS"],
  // FlexPack — owners drive it, Mary can use it (Benjy 8/20)
  "/dashboard/flexpack":  [...FULL_ACCESS, "ESTIMATOR"],
  "/dashboard/jobs":      [...FULL_ACCESS, "CSR", "SALES_REP", "SALES_MANAGER", "DIGITAL_PRESS", "PREPRESS_MANAGER"],
  "/dashboard/job-board":  [...FULL_ACCESS, "CSR"],
  "/dashboard/orders":    [...FULL_ACCESS, "CSR", "SALES_REP", "SALES_MANAGER"],
  "/dashboard/schedule":  [...FULL_ACCESS, "CSR", "DIGITAL_PRESS", "FINISHING_MANAGER"],
  "/dashboard/inventory": [...FULL_ACCESS, "CSR"],
  // Dieline module (Sep 2026): reps size boxes on a call, Mary needs the flat size, prepress reviews
  "/dashboard/dielines":  [...FULL_ACCESS, "CSR", "SALES_REP", "SALES_MANAGER", "ESTIMATOR", "PREPRESS_MANAGER", "FINISHING_MANAGER"],
  "/dashboard/production": [...FULL_ACCESS, "CSR", "DIGITAL_PRESS", "FINISHING_MANAGER"],
  "/dashboard/prototypes": [...FULL_ACCESS, "CSR", "SALES_REP", "SALES_MANAGER", "ESTIMATOR", "FINISHING_MANAGER", "PREPRESS_MANAGER"],
  "/dashboard/shipping":  [...FULL_ACCESS, "CSR", "SHIPPING", "DIGITAL_PRESS", "PREPRESS_MANAGER"],
  "/dashboard/carton-shipping": [...FULL_ACCESS, "CSR", "SALES_REP", "SALES_MANAGER", "ESTIMATOR"], // sales shipping estimate for carton quotes (Nitay 12/29/26)
  "/dashboard/customers": [...FULL_ACCESS, "CSR", "SALES_REP", "SALES_MANAGER", "PREPRESS_MANAGER"],
  "/dashboard/vendors":   [...FULL_ACCESS, "CSR"],
  "/dashboard/purchase-orders": [...FULL_ACCESS, "CSR", "PREPRESS_MANAGER", "SALES_REP", "SALES_MANAGER"], // outside POs (Carrie 12/1); reps see their own jobs' only
  "/dashboard/reports":   [...FULL_ACCESS],
  "/dashboard/plant-floor": [...FULL_ACCESS, "CSR", "OPERATOR", "FINISHING_MANAGER"],
  "/dashboard/settings":  [...FULL_ACCESS, "CSR", "SALES_REP", "SALES_MANAGER", "SHIPPING", "OPERATOR", "FINISHING_MANAGER", "PREPRESS_MANAGER"],
  "/dashboard/admin":     ["OWNER", "GM", "ADMIN"],
};

// Actions each role can perform
export const ACTION_ACCESS: Record<string, AppRole[]> = {
  "quote:create":     [...FULL_ACCESS, "CSR", "SALES_REP", "SALES_MANAGER", "DIGITAL_PRESS"],
  "quote:edit":       [...FULL_ACCESS, "CSR", "DIGITAL_PRESS"],
  "quote:send":       [...FULL_ACCESS, "CSR", "SALES_REP", "SALES_MANAGER", "DIGITAL_PRESS"],
  "quote:approve":    [...FULL_ACCESS],
  "quote:convert":    [...FULL_ACCESS, "CSR", "DIGITAL_PRESS"],
  "quote:delete":     ["OWNER", "GM", "ADMIN"],
  "job:create":       [...FULL_ACCESS, "CSR", "DIGITAL_PRESS"],
  "job:edit":         [...FULL_ACCESS, "CSR", "DIGITAL_PRESS"],
  "job:advance":      [...FULL_ACCESS, "CSR", "OPERATOR", "DIGITAL_PRESS"],
  "job:delete":       ["OWNER", "GM", "ADMIN"],
  "order:create":     [...FULL_ACCESS, "CSR"],
  "order:edit":       [...FULL_ACCESS, "CSR"],
  "customer:create":  [...FULL_ACCESS, "CSR"],
  "customer:edit":    [...FULL_ACCESS, "CSR"],
  "customer:viewAll": [...FULL_ACCESS, "CSR"],  // Sales reps only see their own
  "inventory:edit":   [...FULL_ACCESS, "CSR"],
  "schedule:edit":    [...FULL_ACCESS],
  "shipping:create":  [...FULL_ACCESS, "CSR", "SHIPPING"],
  "shipping:edit":    [...FULL_ACCESS, "SHIPPING"],
  "settings:plant":   ["OWNER", "GM", "ADMIN", "PRODUCTION_MANAGER"],
  "admin:users":      ["OWNER", "GM", "ADMIN"],
  "reports:view":     [...FULL_ACCESS],
  "email:send":       [...FULL_ACCESS, "CSR", "SALES_REP", "SALES_MANAGER"],
};

// Check if a role has access to a page
export function canAccessPage(role: AppRole, path: string): boolean {
  // Find the most specific matching path
  const keys = Object.keys(PAGE_ACCESS).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    if (path.startsWith(key)) {
      return PAGE_ACCESS[key].includes(role);
    }
  }
  return false;
}

// Check if a role can perform an action
export function canPerformAction(role: AppRole, action: string): boolean {
  const allowed = ACTION_ACCESS[action];
  if (!allowed) return false;
  return allowed.includes(role);
}

// Get sidebar items for a role
export function getSidebarItems(role: AppRole): { label: string; href: string }[] {
  const allItems = [
    { label: "Dashboard", href: "/dashboard" },
    { label: "Quotes", href: "/dashboard/quotes" },
    { label: "Jobs", href: "/dashboard/jobs" },
    { label: "Job Board", href: "/dashboard/job-board" },
    { label: "Orders", href: "/dashboard/orders" },
    { label: "Schedule", href: "/dashboard/schedule" },
    { label: "Inventory", href: "/dashboard/inventory" },
    { label: "Dielines", href: "/dashboard/dielines" },
    { label: "Production", href: "/dashboard/production" },
    { label: "Shipping", href: "/dashboard/shipping" },
    { label: "Customers", href: "/dashboard/customers" },
    { label: "Vendors", href: "/dashboard/vendors" },
    { label: "Reports", href: "/dashboard/reports" },
    { label: "Plant Floor", href: "/dashboard/plant-floor" },
    { label: "Settings", href: "/dashboard/settings" },
    { label: "Admin", href: "/dashboard/admin" },
  ];

  return allItems.filter((item) => canAccessPage(role, item.href));
}

// Check if role is "full access"
export function isFullAccess(role: AppRole): boolean {
  return FULL_ACCESS.includes(role);
}

// Roles that can only see their own customer data
export function isRestrictedToOwnCustomers(role: AppRole): boolean {
  return role === "SALES_REP" || role === "SALES_MANAGER";
}
