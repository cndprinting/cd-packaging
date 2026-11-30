// Checks the FlexPack staff price against Nitay's engine (run: npx tsx scripts/flex-staff-check.ts).
import { priceFlexJob } from "../src/lib/flex-staff-quote";
import { quote, RUSH_PREMIUMS } from "../src/lib/flex-online-estimator";

let fail = 0;
const eq = (label: string, a: number, b: number) => {
  const ok = Math.abs(a - b) < 0.011;
  if (!ok) fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}: ${a} vs ${b}`);
};
const cases: any[] = [
  { product: "stand_up_pouch", width_in: 5, height_in: 8, gusset_in: 3, quantity: 5000, skus: 3, structure: "matte_barrier", zipper: "ptc", colors: "cmyk_w", rush: "rush_7_day" },
  { product: "flat_pouch", width_in: 3, height_in: 4, quantity: 20000, skus: 1, structure: "gloss_barrier", zipper: "none", colors: "cmyk_w", rush: "standard_15_day" },
  { product: "rollstock", slit_width_in: 10, cutoff_in: 6, quantity: 50000, skus: 2, structure: "clear_pe", colors: "cmyk_w", rush: "standard_15_day" },
  { product: "roll_label", width_in: 3, height_in: 4, quantity: 10000, skus: 2, structure: "label_white_bopp", finish: "matte_lam", colors: "cmyk", rush: "standard_15_day" },
];
for (const c of cases) {
  const eng = quote(c.product, c);
  // At 40% MARGIN the staff price must equal the website price (same formula, above the $250 floor).
  const r: any = priceFlexJob(c, { mode: "margin", pct: 40 });
  eq(`${c.product} cost`, r.costTotal, eng.cost_total);
  eq(`${c.product} price at 40% margin = website price`, r.priceTotal, eng.price_total);
  const m: any = priceFlexJob(c, { mode: "markup", pct: 30 });
  const sku = c.product === "roll_label" ? 0 : 75 * (c.skus - 1);
  const rush = (RUSH_PREMIUMS as any)[c.rush];
  eq(`${c.product} 30% markup`, m.priceTotal, Math.round((eng.cost_total * 1.3 + sku + rush) * 100) / 100);
  console.log(`   ${c.product}: cost $${r.costTotal}, 30% markup $${m.priceTotal} ($${m.pricePerUnit}/unit, margin ${m.marginPct}%)`);
}
const bad: any = priceFlexJob({ product: "stand_up_pouch", width_in: 8, height_in: 14, gusset_in: 4, quantity: 5000, skus: 1 }, { mode: "markup", pct: 40 });
if (bad.ok) fail++;
console.log(bad.ok ? "FAIL too-tall pouch priced" : `PASS too-tall pouch refused: ${bad.error}`);
const miss: any = priceFlexJob({ product: "flat_pouch", quantity: 5000 }, { mode: "markup", pct: 40 });
const missOk = !miss.ok && miss.missing.join(",") === "width,height";
if (!missOk) fail++;
console.log(missOk ? "PASS missing size reported" : `FAIL missing: ${JSON.stringify(miss)}`);
console.log(fail ? `${fail} FAILED` : "ALL PASSED");
