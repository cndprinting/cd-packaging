// Outside-vendor purchase orders (Carrie 12/1/26), laid out like C&D's FileMaker PO.
// FileMaker's last PO was 58463, so Godzilla suggests 58464 and counts up from the
// highest number it has. While FileMaker is still the backup (December), the CSR
// types the same PO # FileMaker gave, so the two systems can be checked against
// each other (Benjy 12/1). A number can only be used once.
export const PO_FIRST = 58464;
export const PO_LINES = 5;

export type PoLine = { qty: string; description: string; unitCost: number | null; amount: number | null };

const s = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
const money = (v: unknown) => {
  const n = parseFloat(String(v ?? "").replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};

/** Clean the PO lines: amount = qty x unit cost unless typed. */
export function cleanLines(raw: unknown): PoLine[] {
  const rows = Array.isArray(raw) ? raw.slice(0, PO_LINES) : [];
  return rows
    .map((r: any) => {
      const qty = s(r?.qty, 20);
      const unitCost = money(r?.unitCost);
      const q = parseFloat(qty.replace(/,/g, ""));
      const typed = money(r?.amount);
      const amount = typed !== null ? typed : unitCost !== null && Number.isFinite(q) ? Math.round(q * unitCost * 100) / 100 : null;
      return { qty, description: s(r?.description, 2000), unitCost, amount };
    })
    .filter((r) => r.qty || r.description || r.unitCost !== null || r.amount !== null);
}

export const linesTotal = (lines: PoLine[]) => Math.round(lines.reduce((t, l) => t + (l.amount || 0), 0) * 100) / 100;

/** The vendor + header fields a CSR can set. */
export function cleanPo(b: any) {
  const lines = cleanLines(b?.lines);
  return {
    vendor: s(b?.vendor, 120),
    vendorNumber: s(b?.vendorNumber, 40) || null,
    accountNumber: s(b?.accountNumber, 40) || null,
    vendorPhone: s(b?.vendorPhone, 40) || null,
    vendorFax: s(b?.vendorFax, 40) || null,
    vendorCell: s(b?.vendorCell, 40) || null,
    vendorEmail: s(b?.vendorEmail, 120) || null,
    notes: s(b?.notes, 4000) || null,
    category: cleanCategory(b?.category),
    expectedDate: /^\d{4}-\d{2}-\d{2}$/.test(String(b?.expectedDate || "")) ? new Date(`${b.expectedDate}T12:00:00Z`) : null,
    lines,
    totalAmount: linesTotal(lines),
  };
}

export const cleanPoNumber = (v: unknown) => String(v ?? "").trim().replace(/^#/, "").slice(0, 20);
export const validPoNumber = (v: string) => /^\d{3,10}$/.test(v);

/** Next free number: one past the highest numeric PO, never below PO_FIRST. */
export async function nextPoNumber(prisma: any): Promise<string> {
  const rows: { poNumber: string }[] = await prisma.purchaseOrder.findMany({ select: { poNumber: true } });
  const max = rows.reduce((m, r) => (/^\d+$/.test(r.poNumber) ? Math.max(m, parseInt(r.poNumber, 10)) : m), PO_FIRST - 1);
  return String(max + 1);
}

// ─── 12/4/26 demo feedback: the PO module is C&D's one purchasing system ─────────
// A job's purchase lines (PurchaseFlag: paper, ink, dies, outside services) hold the
// ESTIMATE. The PO that covers a line holds what was COMMITTED (its total) and, once
// received, the ACTUAL (what the vendor billed). Each PO counts once, however many
// lines it covers, so nothing is counted twice.

// Who can make, edit, receive or cancel a PO (Benjy 12/4). Reps and everyone else see only.
export const PO_ROLES = ["OWNER", "GM", "ADMIN", "CSR", "ACCOUNTING", "PRODUCTION_MANAGER", "SENIOR_PLANT_MANAGER"];
export const canPo = (role?: string | null) => !!role && PO_ROLES.includes(role);

export const PO_CATEGORIES: [string, string][] = [
  ["outside_service", "Outside service"], ["paper", "Paper"], ["ink", "Ink"], ["die", "Dies"],
  ["materials", "Materials"], ["supplies", "Supplies"], ["other", "Other"],
];
export const cleanCategory = (v: unknown) => {
  const c = String(v ?? "").trim().toLowerCase();
  return PO_CATEGORIES.some(([k]) => k === c) ? c : null;
};

// Purchase-line categories on a job (stored lowercase; old rows may be uppercase).
export const LINE_CATEGORIES: [string, string][] = [
  ["outside_service", "Outside service"], ["paper", "Paper"], ["ink", "Ink"],
  ["cutting_die", "Cutting die"], ["foil_die", "Foil die"], ["other", "Other"],
];
export const lineCategory = (v: unknown) => {
  const c = String(v ?? "").trim().toLowerCase();
  return LINE_CATEGORIES.some(([k]) => k === c) ? c : "other";
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** What a PO costs the job: committed while open, actual once received. */
export const poActual = (po: { status: string; actualAmount?: number | null; totalAmount?: number | null }) =>
  po.status === "received" ? (po.actualAmount ?? po.totalAmount ?? 0) : null;

/** Estimated / committed / actual purchase costs for one job. */
export function jobPurchaseCosts(lines: { estimatedCost?: number | null }[], pos: { status: string; totalAmount?: number | null; actualAmount?: number | null }[]) {
  const live = pos.filter((p) => p.status !== "cancelled");
  const estimated = r2(lines.reduce((t, l) => t + (l.estimatedCost || 0), 0));
  const committed = r2(live.reduce((t, p) => t + (p.totalAmount || 0), 0));
  const received = live.filter((p) => p.status === "received");
  const actual = r2(received.reduce((t, p) => t + (poActual(p) || 0), 0));
  const open = live.length - received.length;
  // Best number to cost the job with right now: actual where received, committed where not.
  const current = r2(actual + live.filter((p) => p.status !== "received").reduce((t, p) => t + (p.totalAmount || 0), 0));
  return { estimated, committed, actual, current, openPos: open, variance: estimated ? r2(current - estimated) : null };
}

/** Keep a job's purchase lines in step with the PO that covers them. */
export async function syncLinesToPo(prisma: any, po: { id: string; poNumber: string; vendor: string; status: string }) {
  if (po.status === "cancelled") {
    await prisma.purchaseFlag.updateMany({ where: { purchaseOrderId: po.id }, data: { purchaseOrderId: null, poNumber: null, status: "needed", orderedDate: null, receivedDate: null } });
    return;
  }
  const received = po.status === "received";
  await prisma.purchaseFlag.updateMany({ where: { purchaseOrderId: po.id }, data: { poNumber: po.poNumber, status: received ? "received" : "ordered", receivedDate: received ? new Date() : null } });
}
