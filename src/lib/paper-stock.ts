// Paper inventory, the way Darrin's inventory sheet works (12/16/26):
//   Available  = every sheet added to inventory        (sheet: "Inv QTY")
//   Allocated  = sheets used on jobs, added up from the paper-out entries (sheet: "INV Used")
//   On Hand    = Available - Allocated                 (sheet: "INVENTORY")
// In the database, InventoryLot.quantityOnHand holds Available and quantityAllocated holds Allocated.
/* eslint-disable @typescript-eslint/no-explicit-any */
export interface StockItem {
  id: string; name: string; description: string | null; sku: string | null; category: string | null; unit: string;
  weight: string | null; coating: string | null; size: string | null; pricePerM: number | null; stockDate: string | null;
  available: number; allocated: number; onHand: number; reorderPoint: number; isShort: boolean; isLow: boolean;
}

export function stockItem(m: any): StockItem {
  const lots: any[] = m.lots || [];
  const available = lots.reduce((s, l) => s + l.quantityOnHand, 0);
  const allocated = lots.reduce((s, l) => s + l.quantityAllocated, 0);
  const onHand = available - allocated;
  return {
    id: m.id, name: m.name, description: m.description, sku: m.sku, category: m.category, unit: m.unit,
    weight: m.weight, coating: m.coating, size: m.size, pricePerM: m.pricePerM, stockDate: m.stockDate,
    available, allocated, onHand, reorderPoint: m.reorderPoint, isShort: onHand < 0, isLow: onHand >= 0 && onHand < m.reorderPoint,
  };
}

/** Low-stock line: 20% of what was added, at least 50 sheets (same rule as the first import). */
export const reorderFor = (qty: number) => Math.max(Math.round(qty * 0.2), 50);

/** "597" and "inv-597" are both INV-597. */
export function cleanSku(v: unknown): string | null {
  const s = String(v ?? "").trim().toUpperCase();
  if (!s) return null;
  return /^\d+$/.test(s) ? `INV-${s}` : s;
}

export const itemNumber = (sku: string | null | undefined) => (sku || "").replace(/^INV-/i, "");

/** Whole sheets: "1,500" -> 1500. Blank -> null. Anything else -> NaN. */
export function sheets(v: unknown): number | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (!/^\d+$|^\d{1,3}(,\d{3})+$/.test(s)) return NaN;
  const n = parseInt(s.replace(/,/g, ""), 10);
  return n <= 100_000_000 ? n : NaN;
}

/** "2026-12-16" -> noon UTC, so it is the same day in every time zone. Blank -> null, bad -> undefined. */
export function dayDate(v: unknown): Date | null | undefined {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (!/^20\d\d-\d\d-\d\d$/.test(s)) return undefined;
  const d = new Date(`${s}T12:00:00Z`);
  return isNaN(+d) || d.toISOString().slice(0, 10) !== s ? undefined : d;
}

/** Shared by add and edit. The name keeps the weight on the end because job tickets pick stock by name. */
export function stockFields(body: any): { error: string } | { data: any } {
  const t = (k: string) => String(body[k] ?? "").trim() || null;
  const description = t("description");
  if (!description) return { error: "Type the description." };
  const price = String(body.pricePerM ?? "").replace(/[$,\s]/g, "");
  if (price && !/^\d*\.?\d+$|^\d+\.$/.test(price)) return { error: "Price per M is a dollar amount, like 188.70." };
  const stockDate = dayDate(body.stockDate);
  if (stockDate === undefined) return { error: "Check the date." };
  const weight = t("weight");
  const name = weight && !description.toLowerCase().endsWith(weight.toLowerCase()) ? `${description} ${weight}` : description;
  return { data: { name, description, sku: cleanSku(body.sku), category: t("category")?.toLowerCase() ?? null, unit: t("unit") || "sheets", weight, coating: t("coating"), size: t("size"), pricePerM: price ? parseFloat(price) : null, stockDate } };
}
