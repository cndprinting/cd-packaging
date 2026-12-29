// Checks for the sales shipping estimate (Benjy 12/29/26). Run: npx tsx scripts/flex-shipping-check.ts
import assert from "node:assert";
import { upsZone, listRate, flexNetLb, estimateShipping, statedZip } from "../src/lib/flex-shipping";
import { cleanSpec } from "../src/lib/flex-staff-quote";

// UPS's own chart and rate guide.
assert.equal(upsZone("33487"), 2); assert.equal(upsZone("30350"), 4); assert.equal(upsZone("60176"), 6);
assert.equal(upsZone("10022"), 6); assert.equal(upsZone("89027"), 8); assert.equal(upsZone("00901"), null); assert.equal(upsZone("96801"), null);
assert.equal(listRate(30, 2), 24.57); assert.equal(listRate(50, 8), 95.59); assert.equal(listRate(1, 5), 14.97);
assert.equal(Math.round(listRate(22, 2) * 100) / 100, 21.02);

// Real UPS shipments from Godzilla with weight, cartons and freight: the range must hold most of them.
const history: [string, number, number, number][] = [ // zip, lb, cartons, what it cost
  ["33558", 34, 1, 15.37], ["34698", 30, 1, 12.54], ["33487", 110, 5, 61.30], ["33606", 2, 1, 11.86], ["60176", 13, 1, 13.02],
  ["30350", 20, 1, 12.13], ["37388", 64, 3, 50.91], ["30350", 19, 1, 12.13], ["33566", 21, 1, 11.89], ["33853", 2, 1, 11.86], ["33549", 10, 1, 11.86], ["10022", 7, 1, 15.85],
];
let inside = 0;
for (const [zip, lb, cartons, cost] of history) {
  const each = listRate(lb / cartons, upsZone(zip)!);
  const low = Math.max(11.85, each * 0.5) * cartons, high = Math.max(11.85, each * 0.8) * cartons;
  const ok = cost >= low - 0.5 && cost <= high + 0.5; if (ok) inside++;
  console.log(`${ok ? "ok " : "OUT"} ${zip} ${lb} lb x${cartons}: paid $${cost}, range $${low.toFixed(2)} to $${high.toFixed(2)}`);
}
assert.ok(inside >= history.length - 1, "the range holds C&D's real shipments");

// A real job: 10,000 stand-up pouches 6 x 9 x 3.25 on matte barrier.
const sup = cleanSpec({ product: "stand_up_pouch", quantity: 10000, width_in: 6, height_in: 9, gusset_in: 3.25, structure: "matte_barrier", colors: "cmyk_w", skus: 3, zipper: "ptc" }).spec;
const lb = flexNetLb(sup);
assert.ok(lb > 200 && lb < 260, `10,000 pouches weigh about 225 lb, got ${lb.toFixed(1)}`);
const e = estimateShipping(sup, "60176");
assert.ok(e.ok && !e.freight && e.low < e.high, "ships by UPS");
console.log("10,000 pouches to Chicago:", e.ok && e.line);
const local = estimateShipping(sup, "34205");
assert.ok(local.ok && local.local && /Shayla/.test(local.line), "Bradenton is flagged local");
console.log("to Bradenton:", local.ok && local.line);
const big = estimateShipping({ ...sup, quantity: 50000 }, "60176");
assert.ok(big.ok && big.freight && /pallet/.test(big.line), "over 500 lb goes to Shayla for freight");
assert.equal(estimateShipping(sup, "123").ok, false);
assert.equal(estimateShipping(cleanSpec({ product: "roll_label", quantity: 5000, width_in: 2, height_in: 2 }).spec, "60176").ok, false, "no label estimate yet");
assert.ok(!(e.ok && /\$\d+\.\d/.test(e.customerLine)), "customer line is whole dollars");

assert.equal(statedZip("Please quote delivered to Schiller Park, IL 60176"), "60176");
assert.equal(statedZip("shipping to zip code 89027 please"), "89027");
assert.equal(statedZip("we need 10000 pouches by March"), "");
assert.equal(statedZip("ship to 60176 or maybe 89027"), "", "two zips: do not guess");
assert.equal(statedZip("C&D Printing, St. Petersburg, FL 33716"), "", "our own zip is not a destination");
console.log("All shipping estimate checks passed.");
