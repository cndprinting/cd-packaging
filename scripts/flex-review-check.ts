// Checks for flexible quotes going to Nitay. No database, no email: npx tsx scripts/flex-review-check.ts
import assert from "node:assert";
import { isFlexLead, priceOptions, flexDraft, draftProblem, flexAnswer, quoteFromEmail, lastReviewAt, customerLine, FLEX_LOG, FLEX_TO_MARY_LOG } from "../src/lib/agent/flex-review";
import { flexGuide } from "../src/lib/flex-assist";

// Which leads are Nitay's
assert(isFlexLead({ productCategory: "Flexible Packaging" }));
assert(isFlexLead({ productCategory: "Packaging", intakeRaw: JSON.stringify({ Product: "Pouches, sachets or rollstock" }) }));
assert(!isFlexLead({ productCategory: "Folding Carton", intakeRaw: JSON.stringify({ "Message to C&D Printing": "cartons holding 56 liquid sachets" }) }), "Ramble: cartons that hold sachets stay with Mary");
assert(!isFlexLead({ productCategory: "Commercial Print", intakeRaw: JSON.stringify({ Message: "I am flexible on paper stock" }) }));
assert(!isFlexLead({ productCategory: "Flexible Packaging", agentLog: JSON.stringify([{ event: FLEX_TO_MARY_LOG }]) }));
assert(!isFlexLead({ productCategory: null, intakeRaw: "not json" }));

// Racquet Rage, same prices as the FlexPack page
const one = { product: "flat_pouch", quantity: 2000, skus: 1, width_in: 3, height_in: 5, structure: "matte_barrier", zipper: "ptc", colors: "cmyk_w" } as any;
const r = priceOptions([one]);
assert.equal(r.priced[0].price, 943.92);
const d = flexDraft({ first: "Jennifer", sender: "Jessica", product: "Your pouches", priced: r.priced, others: true });
console.log(d, "\n---");
assert.equal(draftProblem(d), "");
const q = quoteFromEmail(d);
assert(!/Jennifer|Best regards/.test(q) && q.includes("$943.92"), q);
// Two quantities, a small one at the floor, one the press can't run, missing size
assert.equal(priceOptions([one, { ...one, quantity: 5000 }]).priced.length, 2);
const tiny = priceOptions([{ product: "roll_label", quantity: 100, width_in: 1, height_in: 1 } as any]).priced[0];
assert(tiny.price >= 250 && tiny.notes.length);
assert(priceOptions([{ ...one, height_in: 20 }]).errors[0].includes("too tall"));
assert(priceOptions([{ product: "stand_up_pouch", quantity: 5000 } as any]).errors[0].startsWith("Missing"));
assert(customerLine(priceOptions([{ product: "stand_up_pouch", quantity: 15000, skus: 3, width_in: 6, height_in: 9, gusset_in: 3, rush: "rush_7_day" } as any]).priced[0].spec).includes("3 designs, 7 business day rush"));
// Not priced: can't go out until he fills the blank
const blank = flexDraft({ first: "Ana", sender: "Jessica", product: "Your pouches", priced: [], others: false });
assert.equal(draftProblem(blank), "Fill in the price first.");
assert.equal(draftProblem("Hi, thanks"), "There's no price in the email.");

// Replies
for (const t of ["approved", "Approved!", "Yes, send it", "ok thanks", "Looks good", "Approved\n\nNitay Laor\nC&D Printing\n727-555-0100"]) assert.equal(flexAnswer(t), "send", t);
for (const t of ["approved but make it $1,200", "Approved\nchange the price to 1200 first", "Approved at $1,100", "no", "what film is this?", "wait", "", "Approved?"]) assert.equal(flexAnswer(t), "hold", t);

// An old approval never approves a newer price
assert.equal(lastReviewAt(JSON.stringify([{ at: "2026-12-10T10:00:00Z", event: FLEX_LOG }, { at: "2026-12-11T10:00:00Z", event: `${FLEX_LOG} ($900)` }, { at: "2026-12-12T10:00:00Z", event: "Requested artwork" }]))!.toISOString(), "2026-12-11T10:00:00.000Z");
assert.equal(lastReviewAt(null), null);

const g = flexGuide();
assert(g.startsWith("PRODUCTS") && g.includes("NOT PRICED HERE") && !g.includes("margin_pct"));
console.log("all good");
