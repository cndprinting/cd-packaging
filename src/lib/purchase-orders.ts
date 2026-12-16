// Outside-vendor purchase orders (Carrie 12/1/26), laid out like C&D's FileMaker PO.
// FileMaker's last PO was 58463, so Godzilla suggests 58464 and counts up from the
// highest number it has. While FileMaker is still the backup (December), the CSR
// types the same PO # FileMaker gave, so the two systems can be checked against
// each other (Benjy 12/1). A number can only be used once.
import { PAPER_LINES, paperAmount } from "@/lib/paper-po";
export const PO_FIRST = 58464;
export const PO_LINES = 5;

export type PoLine = { qty: string; description: string; unitCost: number | null; amount: number | null;
  // paper lines only (lib/paper-po): unitCost is the price per 1,000 sheets
  perM?: boolean; size?: string; kind?: string; type?: string; out?: string; cut?: string };

const s = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
const money = (v: unknown) => {
  const n = parseFloat(String(v ?? "").replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};

/** Clean the PO lines: amount = qty x unit cost unless typed. */
export function cleanLines(raw: unknown): PoLine[] {
  const rows = Array.isArray(raw) ? raw.slice(0, raw.some((r: any) => r?.perM) ? PAPER_LINES : PO_LINES) : [];
  return rows
    .map((r: any) => {
      const qty = s(r?.qty, 20);
      const unitCost = money(r?.unitCost);
      const q = parseFloat(qty.replace(/,/g, ""));
      const typed = money(r?.amount);
      const amount = typed !== null ? typed : unitCost !== null && Number.isFinite(q) ? (r?.perM ? paperAmount(q, unitCost) : Math.round(q * unitCost * 100) / 100) : null;
      return { qty, description: s(r?.description, 2000), unitCost, amount, ...(r?.perM ? { perM: true, size: s(r.size, 40), kind: s(r.kind, 30), type: s(r.type, 30), out: s(r.out, 10), cut: s(r.cut, 40) } : {}) };
    })
    .filter((r: any) => r.qty || r.description || r.size || r.kind || r.type || r.out || r.cut || r.unitCost !== null || r.amount !== null);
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

/** Estimated / committed / actual purchase costs for one job.
 *  variance compares like with like: what the bought lines were estimated at vs what
 *  their POs cost (billed where received, PO total where open). Lines not ordered yet
 *  and POs that cover no line are left out of it. */
export function jobPurchaseCosts(
  lines: { estimatedCost?: number | null; purchaseOrderId?: string | null }[],
  pos: { id?: string; status: string; totalAmount?: number | null; actualAmount?: number | null }[],
) {
  const live = pos.filter((p) => p.status !== "cancelled");
  const cost = (p: (typeof pos)[number]) => (p.status === "received" ? (poActual(p) || 0) : (p.totalAmount || 0));
  const estimated = r2(lines.reduce((t, l) => t + (l.estimatedCost || 0), 0));
  const committed = r2(live.reduce((t, p) => t + (p.totalAmount || 0), 0));
  const received = live.filter((p) => p.status === "received");
  const actual = r2(received.reduce((t, p) => t + (poActual(p) || 0), 0));
  // Best number to cost the job with right now: actual where received, committed where not.
  const current = r2(live.reduce((t, p) => t + cost(p), 0));
  const covered = new Set(lines.map((l) => l.purchaseOrderId).filter(Boolean));
  const boughtPos = live.filter((p) => p.id && covered.has(p.id));
  const boughtEst = lines.filter((l) => l.purchaseOrderId && boughtPos.some((p) => p.id === l.purchaseOrderId)).reduce((t, l) => t + (l.estimatedCost || 0), 0);
  const variance = boughtEst > 0 ? r2(boughtPos.reduce((t, p) => t + cost(p), 0) - boughtEst) : null;
  return { estimated, committed, actual, current, openPos: live.length - received.length, variance };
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
