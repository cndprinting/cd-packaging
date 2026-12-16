// Loads Darrin's paper inventory workbook into Godzilla (12/16/26).
//   node --env-file=<env> node_modules/tsx/dist/cli.mjs scripts/import-paper-inventory.mts "<file.xlsx>" [mode]
//   no mode    dry run: says what would happen, changes nothing
//   --fill     updates items already in Godzilla from the file; adds and removes nothing, leaves paper-out rows alone.
//              (The April 2026 import split "1,600" at the comma and saved 0 for every paper over 999 sheets.)
//   --replace  the file becomes the list: adds, updates, and REMOVES items and imported paper-out rows not in it.
//              Entries typed in Godzilla are removed too, because the sheet already counts its own paper-out rows.
import ExcelJS from "exceljs";
import * as E from "../src/lib/prisma";
/* eslint-disable @typescript-eslint/no-explicit-any */
const p = (E as any).prisma ?? ((E as any).default?.material ? (E as any).default : (E as any).default?.default);
const [file, mode] = process.argv.slice(2);
const say = (...a: any[]) => console.log("R", ...a);
const val = (c: any): any => { const v = c?.value; return v && typeof v === "object" && !(v instanceof Date) ? (v.result ?? v.text ?? v.richText?.map((t: any) => t.text).join("") ?? null) : v; };
const txt = (c: any) => String(val(c) ?? "").trim() || null;
const num = (c: any) => { const n = parseFloat(String(val(c) ?? "").replace(/[$,]/g, "")); return isFinite(n) ? n : 0; };
const date = (c: any) => { const v = val(c); const d = v instanceof Date ? v : v ? new Date(v) : null; return d && !isNaN(+d) ? new Date(`${d.toISOString().slice(0, 10)}T12:00:00Z`) : null; };
const type = (s: string | null) => (s || "").toLowerCase().replace(/\.$/, "") || null;

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(file);
const find = (re: RegExp) => { const w = wb.worksheets.find((x) => re.test(x.name)); if (!w) throw new Error(`No sheet like ${re}`); return w; };
// The columns must be where we expect, or stop.
const heads = (w: any, want: Record<number, RegExp>) => { for (const [i, re] of Object.entries(want)) if (!re.test(String(val(w.getRow(2).getCell(+i)) ?? ""))) throw new Error(`${w.name}: column ${i} is "${val(w.getRow(2).getCell(+i))}", expected ${re}`); };
const inv = find(/^INVENTORY/i);
heads(inv, { 1: /item/i, 2: /wgt/i, 3: /c\/\?\/s/i, 4: /txt/i, 5: /size/i, 6: /desc/i, 7: /inventory/i, 8: /price/i, 10: /date/i, 11: /used/i, 12: /qty/i });
const out = find(/Paper OUT/i);
heads(out, { 1: /item/i, 2: /job/i, 4: /date/i, 8: /out/i, 13: /desc/i });

const items = new Map<string, any>();
let off = 0;
inv.eachRow((r: any, i: number) => {
  if (i < 3) return;
  const no = txt(r.getCell(1)), description = txt(r.getCell(6));
  if (!no || !description) return;
  const sku = `INV-${no}`, weight = txt(r.getCell(2));
  const available = Math.round(num(r.getCell(12))), allocated = Math.round(num(r.getCell(11))), shown = Math.round(num(r.getCell(7)));
  if (available - allocated !== shown) { off++; say(`row ${i} ${sku}: the sheet says ${shown}, Inv QTY - INV Used is ${available - allocated}`); }
  if (items.has(sku)) say(`row ${i} ${sku} is in the file twice; first: ${items.get(sku).name} ${items.get(sku).size}, this: ${description} ${weight} ${txt(r.getCell(5))}. The last one wins.`);
  items.set(sku, { sku, description, name: weight && !description.toLowerCase().endsWith(weight.toLowerCase()) ? `${description} ${weight}` : description, weight, coating: txt(r.getCell(3)), category: type(txt(r.getCell(4))), size: txt(r.getCell(5)), pricePerM: num(r.getCell(8)) || null, stockDate: date(r.getCell(10)), available, allocated, shown });
});
const usage: any[] = [];
out.eachRow((r: any, i: number) => {
  const no = txt(r.getCell(1)), job = txt(r.getCell(2));
  if (i < 3 || !job || no === "Total") return;
  usage.push({ itemNumber: no, jobNumber: job, wipStatus: txt(r.getCell(3)), date: date(r.getCell(4)), source: txt(r.getCell(5)), direction: txt(r.getCell(6))?.toUpperCase(), quantityIn: Math.round(num(r.getCell(7))), quantityOut: Math.round(num(r.getCell(8))), weight: txt(r.getCell(9)), coating: txt(r.getCell(10)), stockType: txt(r.getCell(11)), size: txt(r.getCell(12)), description: txt(r.getCell(13)), pricePerM: num(r.getCell(14)), totalOut: num(r.getCell(15)), totalIn: num(r.getCell(16)) });
});
const have: any[] = await p.material.findMany({ include: { lots: true, _count: { select: { requirements: true } } } });
const bySku = new Map(have.map((m) => [m.sku, m]));
const held = (m: any) => m.lots.reduce((s: number, l: any) => s + l.quantityOnHand - l.quantityAllocated, 0);
const sheetsTotal = [...items.values()].reduce((s, x) => s + x.shown, 0);
say(`file: ${items.size} items, ${sheetsTotal} sheets on hand, $${[...items.values()].reduce((s, x) => s + (x.shown * (x.pricePerM || 0)) / 1000, 0).toFixed(2)}, ${usage.length} paper-out rows, ${off} rows whose math is off`);
say(`Godzilla: ${have.length} items. New in the file: ${[...items.keys()].filter((k) => !bySku.has(k)).length}. Not in the file: ${have.filter((m) => !items.has(m.sku)).map((m) => m.sku).join(", ") || "none"}`);
const fits = [...items.values()].filter((x) => { const m = bySku.get(x.sku); return m && m.name.trim() === x.name && held(m) === x.shown; });
say(`same name and same On Hand in both: ${fits.length}`);
const miss = [...items.values()].filter((x) => bySku.has(x.sku) && !fits.includes(x));
say(`Godzilla shows 0 but the file has stock: ${miss.filter((x) => held(bySku.get(x.sku)) === 0 && x.shown > 0).length}, of those 1,000 or more: ${miss.filter((x) => held(bySku.get(x.sku)) === 0 && x.shown > 999).length}`);
const other = miss.filter((x) => !(held(bySku.get(x.sku)) === 0 && x.shown > 999 && bySku.get(x.sku).name.trim() === x.name));
if (other.length) say("other differences:", JSON.stringify(other.map((x) => [x.sku, x.name, x.shown, bySku.get(x.sku).name, held(bySku.get(x.sku))])));

const save = async (tx: any, x: any) => {
  const { available, allocated, shown, ...data } = x;
  const reorderPoint = Math.max(Math.round(shown * 0.2), 50);
  const lot = { quantityOnHand: available, quantityAllocated: allocated, cost: x.pricePerM };
  const m = bySku.get(x.sku);
  if (!m) return tx.material.create({ data: { ...data, reorderPoint, lots: { create: lot } } });
  await tx.material.update({ where: { id: m.id }, data: { ...data, reorderPoint } });
  if (m.lots[0]) await tx.inventoryLot.update({ where: { id: m.lots[0].id }, data: lot });
  else await tx.inventoryLot.create({ data: { ...lot, materialId: m.id } });
};
if (mode === "--fill") {
  await p.$transaction(async (tx: any) => { for (const x of items.values()) if (bySku.has(x.sku)) await save(tx, x); }, { timeout: 300000, maxWait: 20000 });
  say(`filled ${[...items.keys()].filter((k) => bySku.has(k)).length}`);
} else if (mode === "--replace") {
  await p.$transaction(async (tx: any) => {
    const gone = have.filter((m) => !items.has(m.sku) && !m._count.requirements).map((m) => m.id);
    await tx.material.deleteMany({ where: { id: { in: gone } } });
    await tx.paperUsage.deleteMany({});
    for (const x of items.values()) await save(tx, x);
    await tx.paperUsage.createMany({ data: usage });
    say(`replaced: ${gone.length} removed, ${items.size} saved, ${usage.length} paper-out rows`);
  }, { timeout: 300000, maxWait: 20000 });
} else say("dry run, nothing changed");
process.exit(0);
