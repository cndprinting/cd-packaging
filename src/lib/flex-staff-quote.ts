// FLEXPACK STAFF QUOTE (Benjy 11/30/26): Godzilla's FlexPack estimator runs on Nitay's engine
// (src/lib/flex-online-estimator.ts, the same one behind the website price), not HP's workbook port.
//
// The engine supplies the COST (press, clicks, film, lamination, slitting, bag making, fitments).
// The staff price is that cost plus C&D's chosen markup (or margin), plus the engine's own per-design
// changeover charge and rush premium. The website's $250 order minimum is shown as a note, not forced.
//
// SERVER ONLY: holds C&D's costs. The browser talks to /api/flexpack/price and /api/flexpack/assist.
import {
  quote, FlexQuoteError, STRUCTURES, POUCH_STRUCTURES, LABEL_STRUCTURES, LABEL_FINISHES,
  RUSH_PREMIUMS, PER_SKU_CHARGE, PER_SKU_CHARGE_LABEL, MIN_ORDER_PRICE, MAX_USABLE_WIDTH_IN, MAX_REPEAT_IN,
  type Product, type Rush, type Colors,
} from "@/lib/flex-online-estimator";

export type FlexSpec = {
  product: Product;
  quantity: number;          // pouches / labels / impressions (rollstock), all designs together
  skus: number;              // number of designs
  width_in?: number;         // pouch or label width
  height_in?: number;        // pouch or label height
  gusset_in?: number;        // stand-up pouch bottom gusset
  slit_width_in?: number;    // rollstock
  cutoff_in?: number;        // rollstock
  structure: string;
  zipper?: "none" | "ptc" | "slider";
  colors: Colors;
  finish?: (typeof LABEL_FINISHES)[number];
  rush: Rush;
};
export type FlexPricing = { mode: "markup" | "margin"; pct: number };

export const PRODUCT_LABELS: Record<Product, string> = {
  stand_up_pouch: "Stand-up pouch",
  flat_pouch: "Flat pouch (3-side seal)",
  rollstock: "Rollstock",
  roll_label: "Roll labels",
};
export const COLOR_LABELS: Record<Colors, string> = {
  cmyk_w: "CMYK + white",
  cmyk: "CMYK",
  cmy_w: "CMY + white",
  cmyk_ovg_w: "Expanded gamut (CMYKOVG) + white",
  k: "Black only",
};
export const ZIPPER_LABELS = { none: "No zipper", ptc: "Press-to-close zipper", slider: "Slider zipper" } as const;
export const FINISH_LABELS: Record<string, string> = { none: "No coating", gloss_opv: "Gloss varnish", matte_opv: "Matte varnish", gloss_lam: "Gloss laminate", matte_lam: "Matte laminate" };
export const RUSH_LABELS: Record<Rush, string> = {
  standard_15_day: "Standard (15 business days)", rush_12_day: "Rush 12 days", rush_10_day: "Rush 10 days",
  rush_7_day: "Rush 7 days", rush_5_day: "Rush 5 days", rush_3_day: "Rush 3 days",
};

/** Option lists for the page (labels only, no costs). */
export function flexOptions() {
  const s = (keys: readonly string[]) => keys.map((k) => ({ key: k, label: STRUCTURES[k].label }));
  return {
    products: Object.entries(PRODUCT_LABELS).map(([key, label]) => ({ key, label })),
    pouchStructures: s(POUCH_STRUCTURES),
    labelStructures: s(LABEL_STRUCTURES),
    colors: Object.entries(COLOR_LABELS).map(([key, label]) => ({ key, label })),
    zippers: Object.entries(ZIPPER_LABELS).map(([key, label]) => ({ key, label })),
    finishes: LABEL_FINISHES.map((key) => ({ key, label: FINISH_LABELS[key] })),
    rushes: (Object.keys(RUSH_PREMIUMS) as Rush[]).map((key) => ({ key, label: RUSH_LABELS[key], premium: RUSH_PREMIUMS[key] })),
    press: { maxWidthIn: Number(MAX_USABLE_WIDTH_IN.toFixed(1)), maxRepeatIn: MAX_REPEAT_IN },
  };
}

export const defaultFlexSpec = (): FlexSpec => ({
  product: "stand_up_pouch", quantity: 5000, skus: 1, width_in: 5, height_in: 8, gusset_in: 3,
  structure: "matte_barrier", zipper: "ptc", colors: "cmyk_w", rush: "standard_15_day",
});

const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : NaN; };

/** Tidy a spec from the page or the assistant; returns the problems instead of throwing. */
export function cleanSpec(raw: any): { spec: FlexSpec; missing: string[] } {
  const d = defaultFlexSpec();
  const product = (["stand_up_pouch", "flat_pouch", "rollstock", "roll_label"].includes(raw?.product) ? raw.product : d.product) as Product;
  const isLabel = product === "roll_label";
  const okStructures: readonly string[] = isLabel ? LABEL_STRUCTURES : POUCH_STRUCTURES;
  const spec: FlexSpec = {
    product,
    quantity: Math.round(num(raw?.quantity)),
    skus: Math.max(1, Math.round(num(raw?.skus) || 1)),
    structure: okStructures.includes(raw?.structure) ? raw.structure : okStructures[0],
    colors: (Object.keys(COLOR_LABELS).includes(raw?.colors) ? raw.colors : isLabel ? "cmyk" : "cmyk_w") as Colors,
    rush: (Object.keys(RUSH_PREMIUMS).includes(raw?.rush) ? raw.rush : "standard_15_day") as Rush,
  };
  const missing: string[] = [];
  if (!(spec.quantity > 0)) missing.push("quantity");
  if (product === "rollstock") {
    spec.slit_width_in = num(raw?.slit_width_in); spec.cutoff_in = num(raw?.cutoff_in);
    if (!(spec.slit_width_in! > 0)) missing.push("slit width");
    if (!(spec.cutoff_in! > 0)) missing.push("cutoff (repeat) length");
  } else {
    spec.width_in = num(raw?.width_in); spec.height_in = num(raw?.height_in);
    if (!(spec.width_in! > 0)) missing.push("width");
    if (!(spec.height_in! > 0)) missing.push("height");
  }
  if (product === "stand_up_pouch") {
    spec.gusset_in = num(raw?.gusset_in);
    if (!(spec.gusset_in! >= 0)) missing.push("bottom gusset");
  }
  if (product === "stand_up_pouch") spec.zipper = (["none", "ptc", "slider"].includes(raw?.zipper) ? raw.zipper : "ptc");
  if (product === "flat_pouch") spec.zipper = (["none", "ptc"].includes(raw?.zipper) ? raw.zipper : "none");
  if (isLabel) spec.finish = (LABEL_FINISHES as readonly string[]).includes(raw?.finish) ? raw.finish : "none";
  return { spec, missing };
}

export type FlexStaffResult =
  | { ok: false; missing: string[]; error?: string }
  | {
      ok: true;
      costBreakdown: Record<string, number>;
      costTotal: number;
      costPerUnit: number;
      markupAmount: number;
      skuCharge: number;
      rushPremium: number;
      priceTotal: number;
      pricePerUnit: number;
      pricePerM: number;
      marginPct: number;          // effective gross margin on the final price
      layout: string;
      frames: number;
      linearFt: number;
      msi: number;
      pressMinutes: number;
      postMinutes: Record<string, number>;
      structureLabel: string;
      notes: string[];
    };

/** Price a job: Nitay's cost, then C&D's markup or margin. */
export function priceFlexJob(rawSpec: any, pricing: FlexPricing): FlexStaffResult {
  const { spec, missing } = cleanSpec(rawSpec);
  if (missing.length) return { ok: false, missing };
  const pct = Math.min(Math.max(Number(pricing?.pct) || 0, 0), pricing?.mode === "margin" ? 90 : 500);
  let q;
  try {
    q = quote(spec.product, { ...spec } as Record<string, unknown>);
  } catch (e) {
    const msg = e instanceof FlexQuoteError ? e.message.replace(/\s*Route to quote request\.?|;\s*route to quote request\.?/i, "").trim() : "Could not price this job.";
    return { ok: false, missing: [], error: msg };
  }
  const cost = q.cost_total;
  const base = pricing?.mode === "margin" ? cost / (1 - pct / 100) : cost * (1 + pct / 100);
  const skuCharge = (spec.product === "roll_label" ? PER_SKU_CHARGE_LABEL : PER_SKU_CHARGE) * (spec.skus - 1);
  const rushPremium = RUSH_PREMIUMS[spec.rush];
  const price = Math.round((base + skuCharge + rushPremium) * 100) / 100;
  const notes: string[] = [];
  if (price < MIN_ORDER_PRICE) notes.push(`Under the website's $${MIN_ORDER_PRICE} order minimum.`);
  if (spec.product === "roll_label") notes.push("A new label size adds a one-time $100 die charge (not included).");
  if (spec.structure === "soft_touch_barrier") notes.push("Soft-touch film cost is Nitay's assumption; confirm with the vendor.");
  if (spec.product === "roll_label") notes.push("Label stock costs are Nitay's assumptions; confirm with the label-stock vendor.");
  return {
    ok: true,
    costBreakdown: q.cost_breakdown,
    costTotal: cost,
    costPerUnit: q.cost_per_unit,
    markupAmount: Math.round((base - cost) * 100) / 100,
    skuCharge, rushPremium,
    priceTotal: price,
    pricePerUnit: Math.round((price / spec.quantity) * 10000) / 10000,
    pricePerM: Math.round((price / spec.quantity) * 1000 * 100) / 100,
    marginPct: price > 0 ? Math.round(((price - cost) / price) * 1000) / 10 : 0,
    layout: q.layout, frames: q.frames, linearFt: q.total_linear_ft, msi: q.total_msi,
    pressMinutes: q.press_minutes, postMinutes: q.post_minutes,
    structureLabel: q.structure,
    notes,
  };
}

/** One-line description for the quote list. */
export function describeSpec(s: FlexSpec): string {
  const size = s.product === "rollstock"
    ? `${s.slit_width_in}" slit x ${s.cutoff_in}" cutoff`
    : `${s.width_in} x ${s.height_in}${s.product === "stand_up_pouch" ? ` x ${s.gusset_in}` : ""}"`;
  const bits = [PRODUCT_LABELS[s.product], size, STRUCTURES[s.structure]?.label, COLOR_LABELS[s.colors]];
  if (s.zipper && s.zipper !== "none") bits.push(ZIPPER_LABELS[s.zipper]);
  if (s.finish && s.finish !== "none") bits.push(FINISH_LABELS[s.finish]);
  bits.push(`${s.skus} design${s.skus === 1 ? "" : "s"}`);
  if (s.rush !== "standard_15_day") bits.push(RUSH_LABELS[s.rush]);
  return bits.filter(Boolean).join(" · ");
}
