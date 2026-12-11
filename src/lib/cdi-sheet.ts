// Reads Martin's price sheet (the "C&D Industries: quote sheet" workbook). 12/11/26.
import ExcelJS from "exceljs";
import type { Prices, Run } from "@/lib/cdi";
import { tiersOf } from "@/lib/cdi";

export type SheetItem = { sku: string; sector: string; line: string; name: string; spec: string; sort: number; prices: Prices; issue: string | null; note: string | null };
const BEAUTY = ["JAR", "CAP", "LOT", "SPR"];
const FOOD = ["NAP", "TL", "DELI", "FOIL", "PET", "FF", "PC", "BAG", "CAN", "TRAY"];

const num = (c: ExcelJS.Cell): number | null => { const v: any = c.value; const n = typeof v === "number" ? v : v && typeof v === "object" && typeof v.result === "number" ? v.result : NaN; return n > 0 ? n : null; };
const note = (c: ExcelJS.Cell): string => { const n: any = c.note; const t = !n ? "" : typeof n === "string" ? n : (n.texts || []).map((x: any) => x.text).join(""); return t.replace(/^\s*[\w.]+:\s*\n/, "").replace(/\s+/g, " ").trim(); };

export async function readPriceSheet(buf: ArrayBuffer | Buffer): Promise<SheetItem[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as any);
  const ws = wb.getWorksheet("Prices");
  if (!ws) throw new Error("This file has no Prices tab. Use Martin's C&D Industries quote sheet.");
  // Quantities sit under each vendor block: E:K, L:R and S:Y. The gray "lowest" block (Z on) is ignored.
  let head = 0;
  for (let r = 1; r <= 12 && !head; r++) if (num(ws.getCell(r, 5)) === 2500) head = r;
  if (!head) throw new Error("Couldn't find the row of quantities on the Prices tab.");
  const cols: { col: number; qty: number }[] = [];
  for (let c = 5; c <= 25; c++) { const q = num(ws.getCell(head, c)); if (q) cols.push({ col: c, qty: q }); }

  const items: SheetItem[] = [];
  const seen = new Map<string, number>();
  let line = "", lineNote = "", cur: SheetItem | null = null;
  const readRun = (r: number, run: Run) => {
    if (!cur) return;
    const out: Record<string, number> = {};
    for (const { col, qty } of cols) { const v = num(ws.getCell(r, col)); if (v && (!out[qty] || v < out[qty])) out[qty] = Math.round(v * 1e6) / 1e6; }
    if (Object.keys(out).length) cur.prices[run] = out;
    for (const c of [2, 3, ...cols.map((x) => x.col)]) { const t = note(ws.getCell(r, c)); if (t) cur.note = [cur.note, t].filter(Boolean).join(" · "); }
  };
  for (let r = head + 1; r <= ws.rowCount; r++) {
    const a = String(ws.getCell(r, 1).text || "").trim(), d = String(ws.getCell(r, 4).text || "").trim().toLowerCase();
    if (/^[A-Z]{2,5}-\d+$/.test(a)) {
      const n = (seen.get(a) || 0) + 1; seen.set(a, n);
      const prefix = a.split("-")[0];
      cur = { sku: n > 1 ? `${a}-${n}` : a, sector: FOOD.includes(prefix) ? "Food service" : BEAUTY.includes(prefix) ? "Beauty & personal care" : "Other", line, name: String(ws.getCell(r, 2).text || "").trim(), spec: String(ws.getCell(r, 3).text || "").trim(), sort: items.length, prices: {}, issue: n > 1 ? `Martin's sheet uses ${a} twice` : null, note: lineNote || null };
      items.push(cur);
      readRun(r, "plain");
    } else if (d === "printed") readRun(r, "printed");
    else if (a) {
      line = a.split(/\s{2,}\(/)[0].trim(); cur = null; lineNote = "";
      for (let c = 1; c <= 25; c++) { const t = note(ws.getCell(r, c)); if (t && !lineNote.includes(t)) lineNote = [lineNote, t].filter(Boolean).join(" · "); }
    }
  }
  if (!items.length) throw new Error("No items found on the Prices tab.");
  // Anything odd is written on the item, so nobody marks it ready without seeing it.
  for (const it of items) {
    const w: string[] = it.issue ? [it.issue] : [];
    for (const run of ["plain", "printed"] as Run[]) {
      const t = tiersOf(it.prices, run);
      for (let i = 1; i < t.length; i++) if (t[i].cost > t[i - 1].cost * 1.001) w.push(`${run === "plain" ? "Plain" : "Printed"} price goes up at ${t[i].qty.toLocaleString("en-US")}`);
      if (t.some((x) => x.cost >= 3)) w.push("Looks like a price per box, not per piece");
    }
    if (/tariff|duty|dumping/i.test(it.note || "")) w.push("Tariff noted: check it's in the price");
    it.issue = w.join(". ") || null;
  }
  return items;
}

const same = (a: Prices, b: Prices) => (["plain", "printed"] as Run[]).every((run) => JSON.stringify(tiersOf(a, run)) === JSON.stringify(tiersOf(b, run)));

/** Saves a sheet (or just counts, when apply is false). New items and changed prices start Not ready. */
export async function applyPriceSheet(prisma: any, items: SheetItem[], by: string, apply: boolean) {
  const have: any[] = await prisma.cdiItem.findMany();
  const out = { added: 0, changed: 0, same: 0, missing: 0, checks: items.filter((i) => i.issue).length };
  const ops: any[] = [];
  for (const it of items) {
    const old = have.find((x) => x.sku === it.sku);
    const changed = old && !same(old.prices, it.prices);
    if (!old) out.added++; else if (changed) out.changed++; else out.same++;
    const data = { sector: it.sector, line: it.line, name: it.name, spec: it.spec, sort: it.sort, prices: it.prices, issue: it.issue, note: it.note, updatedBy: by };
    ops.push(old ? prisma.cdiItem.update({ where: { id: old.id }, data: { ...data, ...(changed ? { ready: false } : {}) } }) : prisma.cdiItem.create({ data: { sku: it.sku, ...data } }));
  }
  out.missing = have.filter((x) => !items.some((i) => i.sku === x.sku)).length;
  if (apply) await prisma.$transaction(ops);
  return out;
}
