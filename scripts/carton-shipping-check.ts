// Checks for the carton shipping estimate (Nitay 12/29/26). Run: npx tsx scripts/carton-shipping-check.ts
import assert from "node:assert";
import { parseInches, parseTrim, paperGsm, isGlued, setGrams, shipLb, estimateCartonShipping, ltlCarrier, customerText, type CartonComponent } from "../src/lib/carton-shipping";

// Reading the estimate's own words.
assert.equal(parseInches("13 9/16"), 13.5625); assert.equal(parseInches("10"), 10); assert.equal(parseInches("3/4"), 0.75); assert.equal(parseInches("abc"), 0);
assert.deepEqual(parseTrim("14 9/32 x 5 3/32  - with Bleeds"), [14.28125, 5.09375]);
assert.deepEqual(parseTrim("28 23/32 x 10 1/16"), [28.71875, 10.0625]);
assert.equal(parseTrim("see die"), null);
assert.deepEqual(paperGsm("130 LB - Uncoated Cover"), { gsm: 352, known: true });
assert.deepEqual(paperGsm("111 LB - Uncoated Cover"), { gsm: 300, known: true });
assert.deepEqual(paperGsm("180 LB - Coated 1 Side"), { gsm: 350, known: true });
assert.deepEqual(paperGsm("18pt C1S"), { gsm: 350, known: true });
assert.deepEqual(paperGsm("24 pt SBS"), { gsm: 450, known: true });
assert.deepEqual(paperGsm("100 LB Gloss Text"), { gsm: 350, known: false });
assert.equal(isGlued("-Trim to Size -Foil Stamp -dc/gl/fold -Carton Pack"), true);
assert.equal(isGlued("-DC/GL/Fold -Carton Pack"), true);
assert.equal(isGlued("-Trim to Size -Foil Stamp -Diecut/Strip -Carton Pack"), false);

const comp = (name: string, trim: string, paper: string, bindery: string): CartonComponent => {
  const [w, l] = parseTrim(trim)!; return { name, widthIn: w, lengthIn: l, paper, gsm: paperGsm(paper).gsm, glued: isGlued(bindery) };
};
const within = (got: number, want: number, pct = 10) => Math.abs(got - want) / want <= pct / 100;

// Quote 1: Studio Perks 351180, four-piece set.
const q1 = [
  comp("Tray", "13 9/16 x 12 7/16", "130 LB - Uncoated Cover", "-Trim to Size -Foil Stamp -Diecut/Strip -Carton Pack"),
  comp("Tuck Box", "10 15/32 x 6 27/32", "130 LB - Uncoated Cover", "-Trim to Size -Foil Stamp -dc/gl/fold -Carton Pack"),
  comp("Sleeve", "14 9/32 x 5 3/32 - with Bleeds", "111 LB - Uncoated Cover", "-Trim to Size -Clear Foil -dc/gl/fold -Carton Pack"),
  comp("Folder", "8 19/32 x 9 23/32 - with Bleeds", "111 LB - Uncoated Cover", "-Trim to Size -Diecut/Strip -Carton Pack"),
];
assert.ok(within(setGrams(q1), 84, 3), `set is about 84 g, got ${setGrams(q1).toFixed(1)}`);
for (const [qty, want] of [[1000, 210], [5000, 1040], [10000, 2080]] as const) assert.ok(within(shipLb(q1, qty), want), `${qty} sets about ${want} lb, got ${shipLb(q1, qty).toFixed(0)}`);

// Quote 2: Tasty Fine Frozen Foods 351293, one glued carton.
const q2 = [comp("Carton", "28 23/32 x 10 1/16 - with Bleeds", "180 LB - Coated 1 Side 18pt C1S", "-DC/GL/Fold -Carton Pack")];
assert.ok(within(setGrams(q2), 65, 3), `carton is about 65 g, got ${setGrams(q2).toFixed(1)}`);

for (const zip of ["33167", "67401", "94130", "10001"]) {
  const a = estimateCartonShipping(q1, [1000, 5000, 10000], zip);
  assert.ok(a.ok, zip); if (!a.ok) continue;
  assert.deepEqual(a.rows.map((r) => [r.mode, r.pallets]), [["ltl", 1], ["ltl", 1], ["ltl", 2]], `${zip}: one, one and two pallets`);
  for (const r of a.rows) {
    assert.ok(r.estimate >= 350 && r.estimate % (r.estimate < 500 ? 25 : 50) === 0, "floor and rounding");
    assert.ok(r.estimate >= (r.carrier + r.extras) * 1.08 - 0.01, "at least 8% over the carrier figure");
  }
  assert.ok(a.rows[0].estimate <= a.rows[1].estimate && a.rows[1].estimate <= a.rows[2].estimate, "more sets never cost less");
  console.log(`\nQuote 1 to ${zip} (zone ${a.zone})`); console.log(customerText(a));
  console.log("rep:", a.rows.map((r) => `class ${r.freightClass} carrier $${r.carrier.toFixed(0)} + markup $${r.markup.toFixed(0)}`).join(" | "));
  const b = estimateCartonShipping(q2, [1100000], zip);
  assert.ok(b.ok && b.rows[0].mode === "truckload" && /Truckload, quoted separately/.test(customerText(b)), `${zip}: quote 2 is truckload`);
}
const far = estimateCartonShipping(q1, [1000], "94130"), near = estimateCartonShipping(q1, [1000], "33167");
assert.ok(far.ok && near.ok && far.rows[0].estimate > near.rows[0].estimate, "farther costs more");

// Parcel: 500 sets is about 105 lb in 3 cartons.
const p = estimateCartonShipping(q1, [100, 500], "10001");
assert.ok(p.ok && p.rows[0].mode === "parcel" && p.rows[0].cartons === 1 && p.rows[0].estimate >= 45 && p.rows[1].mode === "parcel" && p.rows[1].cartons === 3, "small runs go parcel");
console.log("\nParcel to 10001:"); if (p.ok) console.log(customerText(p));
const res = estimateCartonShipping(q1, [500, 5000], "10001", { liftgate: true, residential: true });
assert.ok(res.ok && p.ok && res.rows[0].estimate >= p.rows[1].estimate && /liftgate delivery, residential address/.test(res.note), "liftgate and residential add cost and change the note");

// The LTL model must sit above the LTL bills on file (Boca Raton, zone 2).
assert.ok(ltlCarrier(210, 2, 70) * 1.08 >= 241 && ltlCarrier(1132, 2, 55) * 1.08 >= 430, "covers the real LTL bills");
assert.ok(ltlCarrier(1999, 5, 55) <= ltlCarrier(2000, 5, 55) + 0.01, "no price drop at a weight break");

// Bad input.
assert.equal(estimateCartonShipping(q1, [1000], "123").ok, false); assert.equal(estimateCartonShipping([], [1000], "10001").ok, false);
assert.equal(estimateCartonShipping(q1, [], "10001").ok, false); assert.equal(estimateCartonShipping(q1, [1000], "96801").ok, false);
console.log("\nAll carton shipping checks passed");
