// Shipping estimate for folding carton quotes (Nitay 12/29/26), the carton side of flex-shipping.ts.
// Input: what is printed on the E&M estimate (trim size, paper and bindery per component, the
// quantity lines) and a delivery zip. Output: one HIGH-SIDE number per quantity line, so the real
// freight bill does not come in above what the customer was told. Shayla's real freight is still
// what goes on the invoice.
//
// Nitay's rules, as written in his email:
// - Weight per piece = flat blank area x gsm. Add 12% (cartons, pallet, wrap, corner boards);
//   glued components add another 5%.
// - Cartons 40 lb max. Up to 150 lb and 8 cartons: parcel. Above that: pallets (1,500 lb, 60" tall).
//   More than 10 pallets: "Truckload, quoted separately".
// - Carrier figure + 8%, rounded up to the next $25 (under $500) or $50, floor $45 parcel / $350 LTL.
//
// Where the carrier figure comes from:
// - Parcel: UPS Ground 2027 LIST rate per carton (the table in flex-shipping.ts). C&D's real UPS
//   bills run 50% to 80% of list, so list is already the high side. There is no FedEx table yet.
// - LTL: a PLANNING MODEL (dollars per 100 lb by distance and weight), NOT FedEx Freight's tariff.
//   FedEx Freight rates need C&D's account. It is set above the three LTL bills Godzilla has
//   ($241 for 210 lb and $430 for 1,132 lb to Boca Raton, $650 for one pallet). Replace ltlCarrier()
//   when real rates or more past bills are on hand.
import { upsZone, listRate } from "@/lib/flex-shipping";

export type CartonComponent = { name: string; widthIn: number; lengthIn: number; paper: string; gsm: number; glued: boolean };
export type CartonShipOptions = { liftgate?: boolean; residential?: boolean };
export type CartonShipRow = {
  quantity: number; shipLb: number; mode: "parcel" | "ltl" | "truckload";
  cartons: number; pallets: number; packages: string; freightClass: number | null;
  carrier: number; extras: number; markup: number; estimate: number;
};
export type CartonShipResult =
  | { ok: false; reason: string }
  | { ok: true; zip: string; zone: number; setGrams: number; local: boolean; rows: CartonShipRow[]; header: string; note: string };

// ---- reading the estimate's own words ----

/** "13 9/16" -> 13.5625. 0 when it is not a number. */
export function parseInches(s: string): number {
  const m = String(s || "").trim().match(/^(\d+(?:\.\d+)?)?(?:\s*[- ]?\s*(\d+)\s*\/\s*(\d+))?$/);
  if (!m || (!m[1] && !m[2])) return 0;
  const whole = m[1] ? Number(m[1]) : 0, frac = m[2] && Number(m[3]) > 0 ? Number(m[2]) / Number(m[3]) : 0;
  return whole + frac;
}

/** "14 9/32 x 5 3/32 - with Bleeds" -> [14.28125, 5.09375]. null when there is no size. */
export function parseTrim(s: string): [number, number] | null {
  const m = String(s || "").match(/(\d+(?:\.\d+)?(?:\s+\d+\s*\/\s*\d+)?|\d+\s*\/\s*\d+)\s*["”]?\s*[xX×]\s*(\d+(?:\.\d+)?(?:\s+\d+\s*\/\s*\d+)?|\d+\s*\/\s*\d+)/);
  if (!m) return null;
  const a = parseInches(m[1]), b = parseInches(m[2]);
  return a > 0 && b > 0 ? [a, b] : null;
}

const POINT_GSM: Record<number, number> = { 12: 230, 14: 270, 16: 300, 18: 350, 20: 380, 24: 450 };
const COVER_GSM: Record<number, number> = { 80: 216, 100: 270, 111: 300, 130: 352 };
export const UNKNOWN_GSM = 350;

/** Paper line ("130 LB Uncoated Cover", "18pt C1S", "180 LB Coated 1 Side") -> gsm. known=false means the 350 default. */
export function paperGsm(paper: string): { gsm: number; known: boolean } {
  const t = String(paper || "");
  const pt = t.match(/(\d{2})\s*(?:pt|point)\b/i);
  if (pt && POINT_GSM[Number(pt[1])]) return { gsm: POINT_GSM[Number(pt[1])], known: true };
  const lb = Number((t.match(/(\d{2,3})\s*(?:lb|#)/i) || [])[1] || 0);
  if (/\btag\b/i.test(t) || (lb === 180 && /coated\s*1\s*side|c1s/i.test(t))) return { gsm: 350, known: true };
  if (/cover/i.test(t) && COVER_GSM[lb]) return { gsm: COVER_GSM[lb], known: true };
  return { gsm: UNKNOWN_GSM, known: false };
}

/** Bindery line: DC/GL/Fold or glue = glued flat; diecut/strip only = flat blanks. */
export function isGlued(bindery: string): boolean {
  return /\bgl\b|glue|dc\s*\/\s*gl/i.test(String(bindery || ""));
}

// ---- weight ----

const SQIN_TO_SQM = 0.00064516, G_PER_LB = 453.592;
const PACK_ALLOWANCE = 0.12, GLUED_ALLOWANCE = 0.05;
export const pieceGrams = (c: CartonComponent) => (c.widthIn || 0) * (c.lengthIn || 0) * SQIN_TO_SQM * (c.gsm || 0);
export const setGrams = (cs: CartonComponent[]) => cs.reduce((t, c) => t + pieceGrams(c), 0);
/** Shipped pounds for a quantity of sets: paper plus Nitay's packing allowances. */
export function shipLb(cs: CartonComponent[], quantity: number): number {
  return cs.reduce((t, c) => t + (pieceGrams(c) * quantity / G_PER_LB) * (1 + PACK_ALLOWANCE + (c.glued ? GLUED_ALLOWANCE : 0)), 0);
}

// ---- packing ----

const CARTON_MAX_LB = 40, PARCEL_MAX_LB = 150, PARCEL_MAX_CARTONS = 8; // confirm with Suzanne what the packers use
const PALLET_MAX_LB = 1500, MAX_PALLETS = 10;
// For the 60" height limit and the freight class. ASSUMPTIONS: board is about 47 lb per cubic foot;
// a carton of flat blanks is 70% board, a carton of glued cartons 50%; a 48 x 40 pallet stacked to
// 54" above the deck holds about 51 cubic feet of cartons (85% of the footprint used).
const BOARD_LB_FT3 = 47, FILL_FLAT = 0.7, FILL_GLUED = 0.5, PALLET_STACK_FT3 = (48 * 40 * 54 / 1728) * 0.85, PALLET_BASE_FT3 = 48 * 40 * 6 / 1728;

function stackFt3(cs: CartonComponent[], quantity: number): number {
  return cs.reduce((t, c) => t + (pieceGrams(c) * quantity / G_PER_LB) / BOARD_LB_FT3 / (c.glued ? FILL_GLUED : FILL_FLAT), 0);
}

// ---- carrier figures ----

// LTL planning model: $ per 100 lb, class 55, 1,000 to 1,999 lb, by UPS zone (used as the distance band).
const LTL_CWT: Record<number, number> = { 2: 42, 3: 46, 4: 52, 5: 60, 6: 70, 7: 82, 8: 95 };
const LTL_MIN: Record<number, number> = { 2: 275, 3: 290, 4: 320, 5: 350, 6: 380, 7: 420, 8: 460 };
const LTL_BREAKS: [number, number][] = [[500, 1.35], [1000, 1.15], [2000, 1], [5000, 0.85], [10000, 0.7], [Infinity, 0.6]];
const CLASS_70 = 1.2;
const LIFTGATE = 150, RESIDENTIAL_LTL = 200, RESIDENTIAL_PARCEL = 7; // assumed accessorials, per shipment / per carton
const MARKUP = 0.08, FLOOR_PARCEL = 45, FLOOR_LTL = 350;
const LOCAL_PREFIXES = new Set([335, 336, 337, 342, 346]);

export function ltlCarrier(lb: number, zone: number, freightClass: number): number {
  const base = LTL_CWT[zone]; if (!base) return 0;
  const brk = LTL_BREAKS.find(([max]) => lb < max)![1];
  // A heavier shipment never costs less than the top of the weight break below it.
  const at = (w: number, f: number) => (w / 100) * base * f;
  let cost = at(lb, brk);
  const i = LTL_BREAKS.findIndex(([max]) => lb < max);
  if (i > 0) cost = Math.max(cost, at(LTL_BREAKS[i - 1][0], LTL_BREAKS[i - 1][1]));
  return Math.max(LTL_MIN[zone], cost * (freightClass === 70 ? CLASS_70 : 1));
}

const roundUp = (n: number) => (n < 500 ? Math.ceil(n / 25) * 25 : Math.ceil(n / 50) * 50);
const num = (n: number) => Math.round(n).toLocaleString("en-US");
export const dollars = (n: number) => `$${num(n)}`;

export function estimateCartonShipping(components: CartonComponent[], quantities: number[], zipRaw: string, opts: CartonShipOptions = {}): CartonShipResult {
  const zip = String(zipRaw || "").trim().slice(0, 5);
  const cs = components.filter((c) => c.widthIn > 0 && c.lengthIn > 0 && c.gsm > 0);
  const qs = quantities.filter((q) => q > 0);
  if (!cs.length) return { ok: false, reason: "Add the trim size and paper for at least one component." };
  if (!qs.length) return { ok: false, reason: "Add at least one quantity." };
  if (!/^\d{5}$/.test(zip)) return { ok: false, reason: "Enter a 5-digit delivery zip." };
  const zone = upsZone(zip);
  if (!zone) return { ok: false, reason: "No estimate for that zip (outside the lower 48). Ask Shayla." };

  const rows: CartonShipRow[] = qs.map((quantity) => {
    const lbExact = shipLb(cs, quantity), lb = Math.ceil(lbExact);
    const cartons = Math.max(1, Math.ceil(lbExact / CARTON_MAX_LB));
    if (lbExact <= PARCEL_MAX_LB && cartons <= PARCEL_MAX_CARTONS) {
      const carrier = listRate(lbExact / cartons, zone) * cartons, extras = opts.residential ? RESIDENTIAL_PARCEL * cartons : 0;
      const estimate = Math.max(FLOOR_PARCEL, roundUp((carrier + extras) * (1 + MARKUP)));
      return { quantity, shipLb: lb, mode: "parcel", cartons, pallets: 0, packages: `${cartons} carton${cartons === 1 ? "" : "s"}`, freightClass: null, carrier, extras, markup: estimate - carrier - extras, estimate };
    }
    const ft3 = stackFt3(cs, quantity);
    const pallets = Math.max(1, Math.ceil(lbExact / PALLET_MAX_LB), Math.ceil(ft3 / PALLET_STACK_FT3));
    if (pallets > MAX_PALLETS) return { quantity, shipLb: lb, mode: "truckload", cartons, pallets, packages: `about ${num(pallets)} pallets`, freightClass: null, carrier: 0, extras: 0, markup: 0, estimate: 0 };
    const density = lbExact / (ft3 / 0.85 + pallets * PALLET_BASE_FT3);
    const freightClass = density >= 15 ? 55 : 70;
    const carrier = ltlCarrier(lbExact, zone, freightClass), extras = (opts.liftgate ? LIFTGATE : 0) + (opts.residential ? RESIDENTIAL_LTL : 0);
    const estimate = Math.max(FLOOR_LTL, roundUp((carrier + extras) * (1 + MARKUP)));
    return { quantity, shipLb: lb, mode: "ltl", cartons, pallets, packages: `${pallets} pallet${pallets === 1 ? "" : "s"}`, freightClass, carrier, extras, markup: estimate - carrier - extras, estimate };
  });

  const service = `Estimate based on ground service, ${opts.liftgate ? "liftgate delivery" : "dock-to-dock"}, ${opts.residential ? "residential address" : "business address"}. Final freight billed at actual.`;
  return { ok: true, zip, zone, setGrams: setGrams(cs), local: LOCAL_PREFIXES.has(Number(zip.slice(0, 3))), rows, header: `Estimated shipping to ${zip}, ground.`, note: service };
}

/** What the customer sees for one line. */
export const customerAmount = (r: CartonShipRow) => (r.mode === "truckload" ? "Truckload, quoted separately" : dollars(r.estimate));

/** Plain-text table for pasting into an email. */
export function customerText(res: Extract<CartonShipResult, { ok: true }>): string {
  const lines = res.rows.map((r) => `${num(r.quantity)} | ${num(r.shipLb)} lb | ${r.packages} | ${customerAmount(r)}`);
  return [res.header, "", "Quantity | Ship weight | Packages | Estimated shipping", ...lines, "", res.note].join("\n");
}

/** The same table as HTML, for the quote email. */
export function customerHtml(res: Extract<CartonShipResult, { ok: true }>): string {
  const td = 'style="border:1px solid #ccc;padding:4px 10px;text-align:left"';
  const head = ["Quantity", "Ship weight", "Packages", "Estimated shipping"].map((h) => `<th ${td}>${h}</th>`).join("");
  const body = res.rows.map((r) => `<tr><td ${td}>${num(r.quantity)}</td><td ${td}>${num(r.shipLb)} lb</td><td ${td}>${r.packages}</td><td ${td}>${customerAmount(r)}</td></tr>`).join("");
  return `<p>${res.header}</p><table style="border-collapse:collapse"><tr>${head}</tr>${body}</table><p>${res.note}</p>`;
}
