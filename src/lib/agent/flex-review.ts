// Wording and rules for flexible packaging quotes (Benjy 12/10/26): for now, pouches and other
// flexible packaging are priced on Nitay's FlexPack engine and go to NITAY to approve, not to Mary.
// Pure functions only; the sending lives in flex-quote.ts.
import { priceFlexJob, cleanSpec, ZIPPER_LABELS, FINISH_LABELS, type FlexSpec } from "@/lib/flex-staff-quote";
import { STRUCTURES } from "@/lib/flex-online-estimator";
import { rollstockTech } from "@/lib/flex-tech-specs";

export const NITAY = "nlaor@cndprinting.com";
export const FLEX_MARGIN = 40; // same margin as the website price

// Lead time for pouches, sachets, labels and printed bags (Benjy 12/13/26). Until Feb 1, 2027 (moved from Jan 15 on 12/31/26, Nitay + Benjy: equipment pushed back) every
// one of these customers is told production starts then. Present it as more capacity for existing
// demand, never as a new department. After Feb 1 it is just the normal one week.
export const FLEX_CAPACITY_DATE = new Date("2027-02-01T05:00:00Z");
export const FLEX_CAPACITY_NOTE = "Just a heads-up, our normal production lead time is approximately one week. Due to increased demand, we're bringing additional HP Indigo equipment online, with production availability beginning February 1. In the meantime, we're happy to coordinate samples, pricing, and artwork so everything is ready to go.";
export const flexLeadTime = (now: Date = new Date()) =>
  now < FLEX_CAPACITY_DATE ? FLEX_CAPACITY_NOTE : "Our normal production lead time is approximately one week after payment and final approval.";

/** Until Feb 1 every pouch/label/bag reply carries the capacity note (Benjy 12/14/26: a RENEX
 *  reply draft offered to "release the order into production"). Inserts it before the sign-off
 *  when the draft doesn't already mention February 1 or the first week of February. */
export function withFlexNote(draft: string, now: Date = new Date()): string {
  if (now >= FLEX_CAPACITY_DATE || /february 1\b|first week of february/i.test(draft)) return draft;
  const note = `<p>${FLEX_CAPACITY_NOTE}</p>`;
  const paras = draft.match(/<p>[\s\S]*?<\/p>/g) || [];
  const last = paras[paras.length - 1];
  if (last && last.replace(/<[^>]+>/g, "").trim().split(/\s+/).length <= 4) {
    const i = draft.lastIndexOf(last);
    return draft.slice(0, i) + note + "\n" + draft.slice(i);
  }
  return draft + "\n" + note;
}
/** Prompt rule for anything drafted to a pouch/label/bag customer before Feb 1. */
export const flexTimingRule = (now: Date = new Date()) => now < FLEX_CAPACITY_DATE
  ? `IMPORTANT: production for this product does NOT start until February 1. Never say or imply the order can go into production, be released, ship, or be delivered sooner, and never quote any other lead time (any lead time in the earlier quote is out of date). Next steps before then are artwork, samples and payment, so everything is ready to go. Include this sentence word for word: "${FLEX_CAPACITY_NOTE}" Anywhere else in the email that the date comes up, say "February 1" or "the first week of February", whichever reads more naturally. Never mention January 15 or any January date, even if an earlier email in the thread did; if the customer asks about a January date they were given, say production availability is now the first week of February.`
  : `If the customer asks about timing or is ready to order, use this word for word: "${flexLeadTime(now)}"`;

/** Pouches, sachets, labels, printed bags, rollstock: gets the flexible lead time wording. */
export function isFlexFamily(lead: { productCategory?: string | null; productName?: string | null; intakeRaw?: string | null; agentLog?: string | null }): boolean {
  if (isFlexLead(lead)) return true;
  const re = /pouch|sachet|label|printed bag|\bbags?\b|flexible|rollstock|stick ?pack/i;
  if (re.test(lead.productCategory || "") || re.test(lead.productName || "")) return true;
  try {
    const raw = JSON.parse(lead.intakeRaw || "{}");
    return Object.entries(raw).some(([k, v]) => /^product$/i.test(k) && re.test(String(v)));
  } catch { return false; }
}

/** Off switch: FLEX_TO_NITAY=off in Vercel sends flexible packaging back to Mary. */
export const flexToNitay = () => process.env.FLEX_TO_NITAY !== "off";

// Markers in the lead's agentLog.
export const FLEX_LOG = "Flexible quote sent to Nitay";
export const FLEX_TO_MARY_LOG = "Nitay sent this one to Mary";
export const FLEX_SENT_LOG = "Flexible quote approved and sent";
export const FLEX_AUTO_LOG = "Flexible quote sent automatically";

// Jessica sends clean flexible quotes herself (Benjy 12/13/26), CC'd to the team like every customer
// email. Everything else still goes to Nitay. Starts only after Nitay has approved one real lead.
export const FLEX_AUTO_CAP = 10000;
/** Off switch: FLEX_AUTO=off in Vercel sends every flexible quote to Nitay again. */
export const flexAutoOn = () => process.env.FLEX_AUTO !== "off";

/** Why this quote needs Nitay, or "" when Jessica can send it herself. */
export function autoSendBlock(o: {
  read: FlexRead | null; priced: FlexPriced[]; errors: string[]; others: string; update: boolean;
  knownCustomer: boolean; hasEmail: boolean; nitayApprovedOne: boolean;
}): string {
  if (!flexAutoOn()) return "Automatic sending is switched off.";
  if (!o.nitayApprovedOne) return "First real one: you approve it before I send any on my own.";
  if (!o.priced.length) return "It couldn't be priced.";
  if (o.errors.length) return "One of the options couldn't be priced.";
  if (o.read?.size_given !== true) return "They didn't give an exact size and quantity, so I filled some in.";
  if (o.read?.target_price) return "They gave a target price or budget, so a person sets the margin.";
  if (o.read?.not_in_price.length) return "They asked for something the estimator doesn't price.";
  if (o.others) return "It comes with items that aren't flexible packaging.";
  if (o.priced.some((p) => p.notes.length)) return "There are notes to check.";
  if (o.priced.some((p) => p.price > FLEX_AUTO_CAP)) return `It's over $${FLEX_AUTO_CAP.toLocaleString("en-US")}.`;
  if (o.knownCustomer) return "They're an existing customer.";
  if (o.update) return "They sent more after the first request.";
  if (!o.hasEmail) return "There's no customer email.";
  return "";
}

/** Is this one Nitay's? Goes by the product, not stray words: cartons that HOLD sachets are Mary's. */
export function isFlexLead(lead: { productCategory?: string | null; intakeRaw?: string | null; agentLog?: string | null }): boolean {
  const log = String(lead.agentLog || "");
  if (log.includes(FLEX_TO_MARY_LOG) || /Proposed folding carton alternative/.test(log)) return false;
  if (/flexible|pouch|rollstock/i.test(lead.productCategory || "")) return true;
  try {
    const raw = JSON.parse(lead.intakeRaw || "{}");
    return Object.entries(raw).some(([k, v]) => /^product$/i.test(k) && /pouch|sachet|rollstock|flexible/i.test(String(v)));
  } catch { return false; }
}

export type FlexRead = {
  options: Partial<FlexSpec>[];   // one per quantity or version the customer asked about
  assumptions: string[];
  not_in_price: string[];         // things they asked for that the engine doesn't price (tear notch, hang hole...)
  cannot_price_reason: string;    // why the flexible part can't be priced; empty when it can
  other_items: string;            // anything that isn't flexible packaging, for Mary ("100 to 150 counter display boxes")
  size_given?: boolean;           // the customer stated an exact size and quantity themselves (needed to send without Nitay)
  target_price?: string;          // a target price or budget they stated, in their words; holds the quote for a person (Nitay 12/28/26)
};
export type FlexPriced = { spec: FlexSpec; price: number; unit: number; cost: number; margin: number; notes: string[] };

// MAPPING RULES IN CODE (Nitay 12/24/26, "Site Mapping.md"). The AI reads the customer's words; these
// three rules are then applied here so they hold no matter what the AI picked.
//   1. A color count ("6 colors") is never expanded gamut. Only these words ask for it.
//   2. White is ON for metallized and clear films, OFF for white film and labels unless they asked for white.
//   3. "Matte" decides the structure when it appears with "metallized" (and nobody said gloss).
const GAMUT_WORDS = /pantone|\bpms\b|spot[- ]colou?rs?|expanded[- ]gamut|\b7[- ]?colou?rs?\b|seven[- ]colou?rs?|cmykovg|\bovg\b|exact (brand )?colou?rs?|brand colou?rs? (is |are |must be )?(exact|critical)|colou?r[- ](match|critical)/i;
// Nitay 12/28/26: a window never goes on metallized film. With a barrier asked for, or on any food or
// supplement, it is the clear (AlOx) barrier film; plain clear film is only for non-food.
const WINDOW_WORDS = /\bwindow(s|ed)?\b/i;
const NO_WINDOW = /\b(no|without( a| any)?|(don'?t|do not|doesn'?t) (need|want)( a| any)?)\s+(clear\s+)?windows?\b|\bwindow\W{0,4}(no|none|n\/a)\b/i;
const FOOD_WORDS = /food|edible|supplement|vitamin|gumm|cand(y|ies)|chocolate|protein|powder|creatine|collagen|coffee|\btea\b|jerky|\bnuts?\b|snack|granola|cookie|spice|seasoning|treats?\b|capsule|tablet/i;
const TARGET_WORDS = /[^\n]*\b(target (cost|price)|budget|price (target|range|point))\b[^\n]*\$\s?\d[^\n]*/i;
/** A target price or budget the customer wrote, or "". A stated range is for a person to price against. */
export function statedTarget(words: string): string {
  const m = words.match(TARGET_WORDS);
  return m ? m[0].replace(/\*+/g, "").trim().slice(0, 160) : "";
}
const WHITE_WORDS = /white ink|plus white|with white|\+ ?white|white under|under-?print|white (layer|base|backing)/i;

/** What the customer (and our own reps) actually wrote: the conversation without the system's own price lines,
 *  which repeat words like "expanded-gamut" and would let a wrong read confirm itself. */
export function customerWords(...parts: (string | null | undefined)[]): string {
  return parts.map((p) => String(p || "")).join("\n").split(/\r?\n/)
    .filter((l) => !/^\s*\[(Agent|FlexPack[^\]]*|Follow-up)\]/i.test(l)).join("\n");
}

/** Apply the three rules to what the AI read. Returns the corrected options and a plain note for each change. */
export function applyMappingRules<T extends Partial<FlexSpec>>(options: T[], words: string): { options: T[]; notes: string[] } {
  const notes = new Set<string>();
  const out = options.map((o) => {
    const s: any = { ...o }, label = s.product === "roll_label";
    const matte = /\bmatte?\b/i.test(words) && !/gloss|shiny|soft[- ]?touch|velvet/i.test(words);
    if (!label && WINDOW_WORDS.test(words) && !NO_WINDOW.test(words)) {
      const clearBarrier = matte || s.structure === "matte_barrier" ? "clear_barrier_matte" : "clear_barrier_gloss";
      if (s.structure === "matte_barrier" || s.structure === "gloss_barrier") {
        s.structure = clearBarrier; notes.add("They asked for a window, so this is priced on the clear barrier film. Metallized film can't have a window.");
      } else if (s.structure === "clear_pe" && FOOD_WORDS.test(words) && !/non[- ]?food/i.test(words)) {
        s.structure = clearBarrier; notes.add("A window on food or supplements is priced on the clear barrier film, not plain clear film.");
      }
    }
    if (!label && matte && (s.structure === "gloss_barrier" || s.structure === "clear_barrier_gloss")) {
      s.structure = s.structure.replace("gloss", "matte"); notes.add("They said matte, so this is priced on the matte film.");
    }
    if (s.colors === "cmyk_ovg_w" && !GAMUT_WORDS.test(words)) {
      s.colors = label ? "cmyk" : "cmyk_w"; notes.add("Priced as full color. A color count is not expanded gamut; only Pantone, spot or exact brand color is.");
    }
    const needsWhite = !label && !!STRUCTURES[s.structure || "matte_barrier"]?.needs_white;
    if (needsWhite && (s.colors === "cmyk" || !s.colors)) s.colors = "cmyk_w";
    if (!needsWhite && (s.colors === "cmyk_w" || (!label && !s.colors)) && !WHITE_WORDS.test(words)) {
      if (s.colors === "cmyk_w") notes.add("No white ink on this material, since they did not ask for it.");
      s.colors = "cmyk";
    }
    return s as T;
  });
  return { options: out, notes: [...notes] };
}

// Nitay 12/28/26: when they ask for three or more quantities of the same job, the margin slides
// down from the smallest quantity. One or two quantities stay at 40%.
export const TIER_MARGINS = [40, 38, 35, 32, 30, 28];
export const TIER_NOTE = `Three or more quantities, so the margin slides ${TIER_MARGINS.join(" / ")}% from the smallest up.`;
export function tierMargins(specs: FlexSpec[]): number[] {
  const key = (s: FlexSpec) => JSON.stringify({ ...s, quantity: 0 });
  const qtys = new Map<string, number[]>();
  for (const s of specs) {
    const q = qtys.get(key(s)) || [];
    if (!q.includes(s.quantity)) q.push(s.quantity);
    qtys.set(key(s), q.sort((a, b) => a - b));
  }
  return specs.map((s) => {
    const q = qtys.get(key(s))!;
    return q.length < 3 ? FLEX_MARGIN : TIER_MARGINS[Math.min(q.indexOf(s.quantity), TIER_MARGINS.length - 1)];
  });
}

/** Price every option on Nitay's engine. An option that can't be priced lands in errors. */
export function priceOptions(options: Partial<FlexSpec>[], max = 4): { priced: FlexPriced[]; errors: string[]; tiered: boolean } {
  const priced: FlexPriced[] = [], errors: string[] = [];
  const specs = options.slice(0, max).map((o) => cleanSpec(o).spec), margins = tierMargins(specs);
  for (const [n, spec] of specs.entries()) {
    const r = priceFlexJob(spec, { mode: "margin", pct: margins[n] });
    if (!r.ok) { errors.push(r.error || `Missing: ${r.missing.join(", ")}`); continue; }
    const price = Math.max(r.priceTotal, 250);
    const notes = r.notes.filter((n) => !/order minimum/.test(n));
    if (r.priceTotal < 250) notes.push("Raised to our $250 order minimum.");
    const per = spec.quantity / spec.skus;
    if (/pouch/.test(spec.product) && per < 500) notes.push(`${Math.round(per).toLocaleString("en-US")} per design is under our 500 minimum.`);
    if (/pouch/.test(spec.product) && per > 25000) notes.push(`${Math.round(per).toLocaleString("en-US")} per design is over the 25,000 the website will price.`);
    if (spec.product === "rollstock" && spec.quantity < 5000) notes.push("Under our 5,000 rollstock minimum.");
    if (spec.product === "roll_label" && per < 250) notes.push("Under our 250 per design label minimum.");
    priced.push({ spec, price, unit: price / spec.quantity, cost: r.costTotal, margin: Math.round(((price - r.costTotal) / price) * 1000) / 10, notes });
  }
  return { priced, errors, tiered: margins.some((m) => m !== FLEX_MARGIN) };
}

export const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const usdUnit = (n: number) => (n < 1 ? `$${n.toFixed(3)}` : usd(n));

const NAMES = { stand_up_pouch: "stand-up pouches", flat_pouch: "flat pouches", rollstock: "rollstock impressions", roll_label: "roll labels" } as const;
const LOOK: Record<string, string> = {
  matte_barrier: "matte barrier film", gloss_barrier: "gloss barrier film", soft_touch_barrier: "soft-touch barrier film", clear_pe: "clear film", clear_barrier_matte: "matte clear barrier film", clear_barrier_gloss: "gloss clear barrier film", white_pe: "white film",
  label_white_bopp: "white BOPP", label_uncoated_paper: "uncoated paper", label_wetstrength_paper: "wet-strength paper",
};
const INK: Record<string, string> = { cmyk_w: "full color plus white", cmyk: "full color", cmy_w: "full color plus white", cmyk_ovg_w: "expanded-gamut color plus white", k: "black only" };

/** The job in the customer's words: `2,000 flat pouches, 3" x 5", matte barrier film, ...` */
export function customerLine(s: FlexSpec): string {
  const size = s.product === "rollstock" ? `${s.slit_width_in}" wide with a ${s.cutoff_in}" repeat`
    : `${s.width_in}" x ${s.height_in}"${s.product === "stand_up_pouch" && s.gusset_in ? ` with a ${s.gusset_in}" bottom gusset` : ""}`;
  const bits = [`${s.quantity.toLocaleString("en-US")} ${NAMES[s.product]}`, size, LOOK[s.structure], INK[s.colors]];
  if (s.zipper && s.zipper !== "none") bits.push(ZIPPER_LABELS[s.zipper].toLowerCase());
  if (s.finish && s.finish !== "none") bits.push(FINISH_LABELS[s.finish].toLowerCase());
  if (s.skus > 1) bits.push(`${s.skus} designs`);
  if (s.rush !== "standard_15_day") bits.push(`${s.rush.match(/\d+/)?.[0]} business day rush`);
  return bits.filter(Boolean).join(", ");
}

/** Job lines for a set of options. When some are 1 design and some are more, the 1-design lines say so. */
export function jobLines(specs: FlexSpec[]): string[] {
  const mixed = new Set(specs.map((s) => s.skus)).size > 1;
  return specs.map((s) => customerLine(s) + (mixed && s.skus === 1 ? ", 1 design" : ""));
}

export const PRICE_BLANK = "$____";

/** The email Nitay approves. A fixed template, never AI wording. With nothing priced it has a blank for his price. */
export function flexDraft(o: { first: string; sender: string; product: string; priced: FlexPriced[]; others: boolean; requote?: boolean; words?: string }): string {
  const names = jobLines(o.priced.map((p) => p.spec));
  const lines = o.priced.length
    ? o.priced.map((p, i) => `${names[i]}: ${usd(p.price)} (${usdUnit(p.unit)} each)`).join("\n\n")
    : `${o.product}: ${PRICE_BLANK}`;
  return [
    `Hi ${o.first},`,
    o.requote ? "Thank you for the details. Here is your updated quote:" : "Thank you for reaching out. Here is your quote:",
    lines,
    "Shipping and any sales tax are extra.",
    flexLeadTime(),
    // Rollstock: the standard technical answers go with the quote (Nitay 12/28/26).
    ...rollstockTech(o.priced.map((p) => p.spec), o.words),
    o.others ? "We are pricing the rest of your request and will send that separately." : "",
    "Happy to adjust the quantity or specs, just reply.",
    `Best regards,\n${o.sender}`,
  ].filter(Boolean).join("\n\n");
}

/** Why this email can't go out yet, or "" when it can. */
export function draftProblem(text: string): string {
  if (/_{2,}/.test(text)) return "Fill in the price first.";
  if (!/\$\s?\d/.test(text)) return "There's no price in the email.";
  return "";
}

/** The quote itself, without the greeting and sign-off: what the lead keeps as its quote. */
export const quoteFromEmail = (text: string) =>
  text.trim().split(/\n\s*\n/).filter((p) => !/^(hi|hello|dear)\b.{0,40}$/i.test(p.trim()) && !/^(best|thanks|thank you|regards|sincerely)\b[^.]{0,20},?\n/i.test(p.trim())).join("\n\n").trim();

/** Nitay's reply to the approve email. Only a plain yes sends; a yes with a change in it is held. */
export function flexAnswer(reply: string): "send" | "hold" {
  const text = (reply || "").split(/\n\s*(?:On \w{3},? \w{3} \d|From: )/)[0].trim();
  const line = (text.split(/\r?\n/)[0] || "").trim().toLowerCase();
  if (!/^(approved?|yes|ok|okay|send( it)?|go ahead|looks good|lgtm|perfect)([\s,.!]+(please|send( it)?|thanks?|thank you|approved?|go ahead|looks good))*[\s.!]*$/.test(line)) return "hold";
  return /[$?]|\b(but|change|instead|make it|except|wait|hold|don'?t|also)\b/i.test(text) ? "hold" : "send";
}

/** When the newest review email went to Nitay. An older "approved" must never approve a newer price. */
export function lastReviewAt(agentLog: string | null | undefined): Date | null {
  try {
    const hit = (JSON.parse(agentLog || "[]") as any[]).filter((e) => String(e?.event || "").startsWith(FLEX_LOG)).pop();
    return hit ? new Date(hit.at) : null;
  } catch { return null; }
}
