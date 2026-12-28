// Nitay's mapping doc, section 9 (12/24/26): run after ANY change to the flexible mapping or the engine.
// No database, no email, no AI: npx tsx scripts/flex-mapping-regression.ts
//
// Prices are the engine's with ZIPPER_COST_PER_INCH_WIDTH = 0.0055 (his doc listed the three zipper
// pouches at the old 0.0065: $2,070 / $4,602 / $26,162; the other four are unchanged). When the zipper
// number changes again, re-baseline cases 1-3 from his Python and change them here in the same commit.
import assert from "node:assert";
import { quote, checkOnline, FlexQuoteError, PER_SKU_CHARGE_LABEL } from "../src/lib/flex-online-estimator";
import { parseFlexSpec } from "../src/lib/flex-web-order";
import { applyMappingRules, customerWords, priceOptions, statedTarget, autoSendBlock, tierMargins, flexDraft, draftProblem, quoteFromEmail } from "../src/lib/agent/flex-review";
import { FLEX_TECH, FDA_WORDING, statedRollKg, impressionsPerRoll, rollstockTech } from "../src/lib/flex-tech-specs";
import { quoteAmount } from "../src/lib/agent/agent";
import { POUCH_STRUCTURES } from "../src/lib/flex-online-estimator";

const near = (got: number, want: number, what: string) => { assert(Math.abs(got - want) <= 5, `${what}: got ${got}, expected ${want}`); console.log("ok ", what, got); };
const sup = (w: number, h: number, g: number, quantity: number) => ({ width_in: w, height_in: h, gusset_in: g, quantity, skus: 1, structure: "matte_barrier", zipper: "ptc", colors: "cmyk_w" });

// ---- The seven price cases ----
near(quote("stand_up_pouch", sup(4.75, 8, 3, 5000)).price_total, 2029.98, "1 SUP 4.75 x 8 x 3, 5,000");
near(quote("stand_up_pouch", sup(6.30, 8.86, 3.15, 10000)).price_total, 4497.08, "2 SUP 6.30 x 8.86 x 3.15, 10,000 (Ipanema)");
near(quote("stand_up_pouch", sup(7.5, 11, 4, 50000)).price_total, 25536.68, "3 SUP 7.5 x 11 x 4, 50,000");
assert.throws(() => checkOnline("stand_up_pouch", sup(7.5, 11, 4, 50000)), FlexQuoteError, "3: over 25,000 per design must go to a person online");
console.log("ok  3 website sends 50,000 to a person");
const roll = { slit_width_in: 8, cutoff_in: 8, quantity: 40000, structure: "clear_pe" };
const r4 = quote("rollstock", { ...roll, colors: "cmyk_w" });
near(r4.price_total, 5042.47, "4 Rollstock 8 x 8 clear, full color plus white, 40,000"); near(r4.cost_total, 3025.48, "4 cost");
const r5 = quote("rollstock", { ...roll, colors: "cmyk_ovg_w" });
near(r5.price_total, 6245.40, "5 Rollstock 8 x 8 clear, expanded gamut, 40,000"); near(r5.cost_total, 3747.24, "5 cost");
near(quote("flat_pouch", { width_in: 3.5, height_in: 4.5, quantity: 2500, structure: "soft_touch_barrier", colors: "cmyk_w", zipper: "none" }).price_total, 1129.27, "6 Flat pouch 3.5 x 4.5 soft touch, 2,500");
assert.equal(PER_SKU_CHARGE_LABEL, 0, "labels must not carry a per-design charge");
near(quote("roll_label", { width_in: 2.5, height_in: 2.5, quantity: 16000, skus: 16, structure: "label_uncoated_paper", colors: "cmyk", finish: "none" }).price_total, 502.30, "7 Label 2.5 x 2.5 paper, 16,000 in 16 designs");

// ---- The three rules, on the real requests ----
const wondervan = customerWords(`Inbound web lead. Film width approx 8 inches. Printed, 6 colors. Artwork supplied as a Photoshop file.
[Customer's reply, verbatim] File is Photoshop file so a window in the design can still be seen.  Design has 6 colors if that is important to you.
[Agent] Priced on FlexPack for Nitay to approve: 40,000 rollstock impressions, 8" wide with a 8" repeat, clear film, expanded-gamut color plus white = $6,245.40`);
const w = applyMappingRules([{ product: "rollstock", quantity: 40000, slit_width_in: 8, cutoff_in: 8, structure: "clear_pe", colors: "cmyk_ovg_w" } as any], wondervan);
assert.equal(w.options[0].colors, "cmyk_w", "Wondervan: 6 colors is not expanded gamut");
near(priceOptions(w.options).priced[0].price, 5042.47, "Wondervan '6 colors' now prices as full color plus white");
assert.equal(applyMappingRules([{ product: "rollstock", structure: "clear_pe", colors: "cmyk_ovg_w" } as any], "Our red must be an exact Pantone 186 match").options[0].colors, "cmyk_ovg_w", "Pantone keeps expanded gamut");
assert.equal(applyMappingRules([{ product: "stand_up_pouch", structure: "matte_barrier", colors: "cmyk_ovg_w" } as any], "7 color process please").options[0].colors, "cmyk_ovg_w", "7 color keeps expanded gamut");

const ipanema = "Size: 160 x 225 x 80 mm. Metallized film, matte finish, full color plus white, press-to-close zipper, tear notch";
const ip = applyMappingRules([{ product: "stand_up_pouch", quantity: 10000, skus: 1, width_in: 6.30, height_in: 8.86, gusset_in: 3.15, structure: "gloss_barrier", zipper: "ptc", colors: "cmyk" } as any], ipanema);
assert.equal(ip.options[0].structure, "matte_barrier", "matte wins over metallized");
assert.equal(ip.options[0].colors, "cmyk_w", "white is on for metallized film");
near(priceOptions(ip.options).priced[0].price, 4497.08, "Ipanema read wrong on purpose (gloss, no white) still prices as matte plus white");
assert.equal(applyMappingRules([{ product: "stand_up_pouch", structure: "gloss_barrier" } as any], "matte or gloss, price both").options[0].structure, "gloss_barrier", "when they also said gloss, the read stands");

assert.equal(applyMappingRules([{ product: "stand_up_pouch", structure: "clear_pe", colors: "cmyk" } as any], "full color").options[0].colors, "cmyk_w", "clear film gets white");
assert.equal(applyMappingRules([{ product: "stand_up_pouch", structure: "white_pe", colors: "cmyk_w" } as any], "plain white film, full color").options[0].colors, "cmyk", "white film: no white ink unless asked");
assert.equal(applyMappingRules([{ product: "stand_up_pouch", structure: "white_pe", colors: "cmyk_w" } as any], "white film with white ink under the logo").options[0].colors, "cmyk_w", "white film: white ink when asked");
assert.equal(applyMappingRules([{ product: "roll_label", structure: "label_white_bopp", colors: "cmyk_w" } as any], "full color labels").options[0].colors, "cmyk", "labels: no white unless asked");
assert.equal(applyMappingRules([{ product: "roll_label", structure: "label_white_bopp", colors: "cmyk_ovg_w" } as any], "6 color labels").options[0].colors, "cmyk", "labels: a color count is full color");
console.log("ok  mapping rules");

// ---- Nitay 12/28/26 ("Changes to the estimator"): clear barrier film, window rules, target price, quantity tiers ----
const bc = (structure: string) => ({ width_in: 6, height_in: 9, gusset_in: 3.25, quantity: 10000, skus: 3, structure, zipper: "ptc", colors: "cmyk_w" });
near(quote("stand_up_pouch", bc("matte_barrier")).price_total, 4484, "8 SUP 6 x 9 x 3.25, 10,000, 3 designs, matte_barrier");
near(quote("stand_up_pouch", bc("clear_pe")).price_total, 3955, "9 same, clear_pe");
near(quote("stand_up_pouch", bc("clear_barrier_matte")).price_total, 4946, "10 same, clear_barrier_matte");
near(quote("stand_up_pouch", bc("clear_barrier_gloss")).price_total, 4507, "11 same, clear_barrier_gloss");
assert.throws(() => parseFlexSpec({ product: "stand_up_pouch", quantity: 10000, width_in: 6, height_in: 9, gusset_in: 3.25, structure: "clear_barrier_matte" }), FlexQuoteError, "the website must not sell the placeholder-cost film");

const brainCandy = customerWords(`**Size:** 6 x 9 x 3.25 inches, holding 90 gummies (270 g).
**Stock:** Food-grade, high-barrier laminate with clear window and resealable zipper.
**Finish:** Premium matte white, full-color printing, front and back.
**Quantity:** 10,000 pouches across 3 flavors.
**Target Cost:** $0.40-$0.62 per pouch.
[FlexPack for Shimmie] not priced (A clear window on metallized/high-barrier film is not priced here and needs a manual quote.)`);
const pick = (structure: string, words: string, product = "stand_up_pouch") => applyMappingRules([{ ...bc(structure), product } as any], words).options[0].structure;
assert.equal(pick("matte_barrier", brainCandy), "clear_barrier_matte", "Brain Candy: window plus barrier, matte");
assert.equal(pick("gloss_barrier", brainCandy), "clear_barrier_matte", "Brain Candy read as gloss: matte still wins");
assert.equal(pick("clear_pe", brainCandy), "clear_barrier_matte", "Brain Candy read as plain clear: gummies get the barrier film");
near(priceOptions(applyMappingRules([{ ...bc("matte_barrier"), product: "stand_up_pouch" } as any], brainCandy).options).priced[0].price, 4946.40, "Brain Candy now prices on the clear barrier film");
assert.equal(pick("gloss_barrier", "Metallized mylar bag with a clear window for coffee"), "clear_barrier_gloss", "window plus metallized, no finish: gloss clear barrier");
assert.equal(pick("clear_pe", "Clear pouch with a window for protein powder"), "clear_barrier_gloss", "window on a supplement, no film stated");
assert.equal(pick("clear_pe", "Poly bag with a window for kids socks"), "clear_pe", "window on apparel stays plain clear film");
assert.equal(pick("clear_pe", "Window pouch for dog toys, non-food"), "clear_pe", "non-food stays plain clear film");
assert.equal(pick("matte_barrier", "Matte barrier pouch for gummies, no window needed"), "matte_barrier", "no window: metallized barrier stands");
assert.equal(pick("soft_touch_barrier", "soft touch pouch with a window"), "soft_touch_barrier", "soft touch with a window is left for a person");

assert.match(statedTarget(brainCandy), /Target Cost: \$0\.40/, "the stated target is picked up");
assert.equal(statedTarget("5,000 pouches 5 x 8 x 3 matte"), "", "no target, nothing flagged");
const auto = (target_price: string) => autoSendBlock({ read: { options: [], assumptions: [], not_in_price: [], cannot_price_reason: "", other_items: "", size_given: true, target_price }, priced: priceOptions([{ ...bc("matte_barrier"), product: "stand_up_pouch" } as any]).priced, errors: [], others: "", update: false, knownCustomer: false, hasEmail: true, nitayApprovedOne: true });
assert.equal(auto(""), "", "clean job with no target still sends on its own");
assert.match(auto("$0.40 to $0.62 per pouch"), /target price/, "a stated target holds the quote for a person");

const tiers = (qs: number[]) => priceOptions(qs.map((quantity) => ({ product: "stand_up_pouch", ...sup(5, 8, 3, quantity) } as any)), 12);
assert.deepEqual(tiers([5000, 10000]).priced.map((p) => p.margin), [40, 40], "two quantities stay at 40%");
assert.equal(tiers([5000, 10000]).tiered, false);
const six = tiers([25000, 1000, 2500, 5000, 10000, 15000, 20000]);
assert.deepEqual(six.priced.map((p) => p.margin), [28, 40, 38, 35, 32, 30, 28], "3+ quantities slide 40 / 38 / 35 / 32 / 30 / 28 from the smallest up");
assert.equal(six.tiered, true);
assert.deepEqual(tierMargins([{ ...sup(5, 8, 3, 5000), product: "stand_up_pouch" }, { ...sup(5, 8, 3, 10000), product: "stand_up_pouch" }, { ...sup(6, 9, 3, 5000), product: "stand_up_pouch" }] as any), [40, 40, 40], "three options that are not the same job do not slide");
console.log("ok  clear barrier film, window rules, target price, quantity tiers");

// Rollstock technical answers (Nitay 12/28/26, rollstock_tech_specs.md).
for (const k of POUCH_STRUCTURES) assert.ok(FLEX_TECH[k], `technical sheet has ${k}`);
assert.equal(statedRollKg("printed film, 25 kg rolls"), 25);
assert.equal(Math.round(statedRollKg("rolls of 40 lb each") * 10) / 10, 18.1);
assert.equal(statedRollKg("12 rolls, 500 kg total"), 0, "a total weight is not a roll weight");
assert.equal(statedRollKg("no weight given"), 0);
assert.equal(Math.round(impressionsPerRoll(25, 8, 8, 115)), 5265, "Nitay's formula: 25 kg, 8 x 8, 115 gsm");
const rollJob = priceOptions([{ product: "rollstock", quantity: 40000, slit_width_in: 8, cutoff_in: 8, structure: "matte_barrier", colors: "cmyk_w", skus: 1 } as any]).priced;
const rollDraft = flexDraft({ first: "Ana", sender: "Jessica", product: "Your pouches", priced: rollJob, others: false, words: "film for our VFFS machine, 25 kg rolls" });
assert.ok(rollDraft.includes("12 µ matte PET / 12 µ metallized PET / 89 µ (3.5 mil) LLDPE"), "layers and microns");
assert.ok(rollDraft.includes("Typical values for this structure are OTR 0.05 cc/100 in²/day and WVTR 0.04 g/100 in²/day. The film manufacturer's certified data sheet ships with your samples."), "barrier always says typical");
assert.ok(rollDraft.includes("initiates at about 110 °C and seals cleanly through 160 °C"), "seal range");
assert.ok(rollDraft.includes('76 mm (3") standard'), "core");
assert.ok(rollDraft.includes("about 5,300 impressions per 25 kg roll"), "roll yield at their weight");
assert.ok(rollDraft.includes(FDA_WORDING), "FDA wording word for word");
assert.ok(!flexDraft({ first: "Ana", sender: "Jessica", product: "Your pouches", priced: rollJob, others: false, words: "no weight" }).includes("Roll yield"), "no yield without a stated roll weight");
assert.equal(draftProblem(rollDraft), "", "the draft can still send");
assert.equal(quoteAmount(quoteFromEmail(rollDraft)), rollJob[0].price, "the technical text adds no dollar figure");
const pouchJob = priceOptions([{ product: "stand_up_pouch", quantity: 10000, width_in: 6, height_in: 9, gusset_in: 3.25, structure: "matte_barrier", colors: "cmyk_w", skus: 3, zipper: "ptc" } as any]).priced;
assert.ok(!flexDraft({ first: "Ana", sender: "Jessica", product: "Your pouches", priced: pouchJob, others: false }).includes("Film details"), "pouch quotes are unchanged");
assert.equal(rollstockTech([...rollJob, ...rollJob].map((p) => p.spec)).length, 1, "one block per film");
console.log("ok  rollstock technical answers\nAll flexible mapping checks passed.");
