// Broad-strokes shipping estimate for flexible quotes (Benjy 12/29/26). For the SALES team only:
// a range to give a customer who asks "about how much to deliver to my zip". Shayla's real
// freight number is still hers and is what goes on the invoice.
//
// Where the numbers come from:
// - Weight: the finished film area times the film weight (gsm) in Nitay's structure sheet.
// - Zone: UPS's own Ground zone chart for origin 337 (St. Petersburg), read from ups.com 12/29/26.
// - Rate: UPS Ground 2027 Daily Rates (list, effective 12/21/26), read from ups.com 12/29/26.
// - Adjustment: the 33 UPS shipments in Godzilla with a freight cost came in at about 50% to 80%
//   of list, with a floor near $11.85 a carton. So the range is list x 0.50 to list x 0.80.
// To move to live rates on C&D's UPS account later, replace cartonRange().
import type { FlexSpec } from "@/lib/flex-staff-quote";
import { FLEX_TECH } from "@/lib/flex-tech-specs";

export const SHIP_ORIGIN_ZIP = "33716";
const ZONES = [2, 3, 4, 5, 6, 7, 8];
// UPS Ground 2027 Daily Rates, $ by billable lb, zones 2-8.
const RATES: [number, number[]][] = [
  [1, [12.70, 13.14, 14.34, 14.97, 15.50, 15.74, 15.95]],
  [5, [15.06, 16.67, 18.20, 19.79, 20.64, 21.80, 23.05]],
  [10, [16.85, 17.99, 19.86, 21.67, 22.45, 25.24, 27.85]],
  [15, [19.02, 20.24, 21.26, 24.02, 27.75, 33.47, 37.33]],
  [20, [20.34, 22.74, 23.18, 28.57, 33.33, 40.62, 45.89]],
  [25, [22.04, 25.57, 27.27, 32.70, 40.28, 48.68, 55.93]],
  [30, [24.57, 28.96, 31.71, 38.08, 47.61, 55.41, 65.75]],
  [35, [26.30, 32.16, 35.87, 42.56, 52.98, 62.73, 74.36]],
  [40, [28.67, 34.77, 39.62, 47.51, 59.36, 69.87, 81.13]],
  [45, [30.35, 37.49, 43.50, 52.73, 65.87, 79.79, 88.44]],
  [50, [31.28, 38.76, 46.19, 56.15, 70.67, 85.38, 95.59]],
];
// UPS Ground zones from origin 337, by destination 3-digit ZIP prefix: [first, last, zone].
// Prefixes UPS does not list (and Puerto Rico, Hawaii, Alaska) get no estimate.
const ZONE_CHART: [number, number, number][] = [
  [5, 5, 6], [10, 69, 6], [70, 89, 5],
  [100, 100, 6], [101, 104, 5], [105, 107, 6], [108, 108, 5], [109, 109, 6], [110, 111, 5], [112, 112, 6], [113, 113, 5], [114, 146, 6], [147, 147, 5], [148, 149, 6], [150, 187, 5], [188, 188, 6], [189, 212, 5], [214, 268, 5],
  [270, 276, 4], [277, 279, 5], [280, 312, 4], [313, 313, 3], [314, 314, 4], [315, 317, 3], [318, 319, 4], [320, 324, 3], [325, 325, 4], [326, 329, 2], [330, 333, 3], [334, 339, 2], [341, 342, 2], [344, 344, 2], [346, 347, 2], [349, 349, 2],
  [350, 352, 4], [354, 362, 4], [363, 363, 3], [364, 369, 4], [370, 370, 5], [371, 371, 4], [372, 372, 5], [373, 374, 4], [375, 375, 5], [376, 379, 4], [380, 383, 5], [384, 385, 4], [386, 387, 5], [388, 397, 4], [398, 398, 3], [399, 399, 4],
  [400, 418, 5], [420, 427, 5], [430, 479, 5], [480, 480, 6], [481, 482, 5], [483, 489, 6], [490, 492, 5], [493, 516, 6],
  [520, 525, 6], [526, 526, 5], [527, 528, 6], [530, 532, 6], [534, 535, 6], [537, 551, 6], [553, 564, 6], [565, 567, 7], [570, 573, 6], [574, 577, 7], [580, 588, 7], [590, 592, 8], [593, 593, 7], [594, 599, 8],
  [600, 602, 6], [603, 604, 5], [605, 606, 6], [607, 609, 5], [610, 612, 6], [613, 620, 5], [622, 631, 5], [633, 634, 5], [635, 635, 6], [636, 639, 5], [640, 641, 6], [644, 646, 6], [647, 648, 5], [649, 649, 6], [650, 658, 5], [660, 662, 6], [664, 666, 6], [667, 667, 5], [668, 672, 6], [673, 673, 5], [674, 681, 6], [683, 691, 6], [692, 693, 7],
  [700, 701, 4], [703, 705, 4], [706, 706, 5], [707, 708, 4], [710, 712, 5], [713, 714, 4], [716, 729, 5], [730, 731, 6], [733, 733, 5], [734, 739, 6], [740, 741, 5], [743, 745, 5], [746, 746, 6], [747, 768, 5], [769, 769, 6], [770, 770, 5], [772, 787, 5], [788, 788, 6], [789, 789, 5], [790, 798, 6],
  [799, 816, 7], [820, 830, 7], [831, 838, 8], [840, 844, 8], [845, 845, 7], [846, 847, 8], [850, 853, 7], [855, 857, 7], [859, 860, 7], [863, 863, 7], [864, 864, 8], [865, 865, 7], [870, 871, 7], [873, 875, 7], [877, 877, 6], [878, 880, 7], [881, 882, 6], [883, 883, 7], [884, 884, 6], [885, 885, 7],
  [889, 891, 8], [893, 895, 8], [897, 898, 8], [900, 908, 8], [910, 928, 8], [930, 961, 8], [970, 986, 8], [988, 994, 8],
];
// Tampa Bay and Bradenton/Sarasota: usually our own truck or a pickup, which is Shayla's call.
const LOCAL_PREFIXES = new Set([335, 336, 337, 342, 346]);

const LOW = 0.5, HIGH = 0.8, FLOOR = 11.85; // from C&D's own UPS history in Godzilla
const CARTON_NET_LB = 38, CARTON_TARE_LB = 2; // ASSUMPTION until Shayla gives packing rules
const PACK_ALLOWANCE = 1.08;                  // zipper, seals, roll cores
export const PARCEL_MAX_LB = 500;             // above this it is pallet freight, a real quote from Shayla

export function upsZone(zip: string): number | null {
  const m = String(zip || "").trim().match(/^(\d{3})\d{2}(?:-\d{4})?$/);
  if (!m) return null;
  const p = Number(m[1]);
  return ZONE_CHART.find(([a, b]) => p >= a && p <= b)?.[2] ?? null;
}

/** UPS Ground list rate for one carton, interpolated between the published weights. */
export function listRate(lb: number, zone: number): number {
  const z = ZONES.indexOf(zone);
  if (z < 0) return 0;
  const w = Math.min(Math.max(Math.ceil(lb), 1), 50);
  for (let i = 0; i < RATES.length - 1; i++) {
    const [w0, r0] = RATES[i], [w1, r1] = RATES[i + 1];
    if (w >= w0 && w <= w1) return r0[z] + ((r1[z] - r0[z]) * (w - w0)) / (w1 - w0);
  }
  return RATES[RATES.length - 1][1][z];
}

/** Finished weight of the job in pounds, before cartons. 0 when the film has no weight on file (labels). */
export function flexNetLb(s: FlexSpec): number {
  const t = FLEX_TECH[s.structure];
  if (!t) return 0;
  const sqIn = s.product === "rollstock" ? (s.slit_width_in || 0) * (s.cutoff_in || 0)
    : 2 * (s.width_in || 0) * (s.height_in || 0) + (s.product === "stand_up_pouch" ? (s.width_in || 0) * (s.gusset_in || 0) : 0);
  const grams = sqIn * 0.00064516 * t.gsm * (s.quantity || 0) * PACK_ALLOWANCE;
  return grams / 453.592;
}

export type ShipEstimate =
  | { ok: false; reason: string }
  | { ok: true; zip: string; zone: number; lb: number; cartons: number; low: number; high: number; local: boolean; freight: boolean; line: string; customerLine: string };

const round5 = (n: number, up: boolean) => (up ? Math.ceil(n / 5) : Math.floor(n / 5)) * 5;

export function estimateShipping(spec: FlexSpec, zipRaw: string): ShipEstimate {
  const zip = String(zipRaw || "").trim().slice(0, 5);
  if (!/^\d{5}$/.test(zip)) return { ok: false, reason: "Enter a 5-digit zip code." };
  if (spec.product === "roll_label") return { ok: false, reason: "No shipping estimate for labels yet. Ask Shayla." };
  const net = flexNetLb(spec);
  if (!(net > 0)) return { ok: false, reason: "Finish the job (size and quantity) first." };
  const zone = upsZone(zip);
  if (!zone) return { ok: false, reason: "No estimate for that zip (outside the lower 48 or not on UPS's chart). Ask Shayla." };
  const cartons = Math.max(1, Math.ceil(net / CARTON_NET_LB));
  const lb = Math.round(net + cartons * CARTON_TARE_LB);
  const local = LOCAL_PREFIXES.has(Number(zip.slice(0, 3)));
  if (lb > PARCEL_MAX_LB) {
    return { ok: true, zip, zone, lb, cartons, low: 0, high: 0, local, freight: true,
      line: `About ${lb.toLocaleString("en-US")} lb. That ships on a pallet, so it needs a freight quote from Shayla.`,
      customerLine: "An order this size ships on a pallet. We will send you a freight quote." };
  }
  const each = listRate(lb / cartons, zone);
  const low = round5(Math.max(FLOOR, each * LOW) * cartons, false), high = Math.max(low + 5, round5(Math.max(FLOOR, each * HIGH) * cartons, true));
  const range = `$${low.toLocaleString("en-US")} to $${high.toLocaleString("en-US")}`;
  return { ok: true, zip, zone, lb, cartons, low, high, local, freight: false,
    line: `About ${range} by UPS Ground to ${zip} (about ${lb.toLocaleString("en-US")} lb in ${cartons} carton${cartons === 1 ? "" : "s"}).${local ? " That zip is in our local area, so ask Shayla about our truck or a pickup." : ""}`,
    customerLine: `Shipping to ${zip} by ground should run about ${range}. This is an estimate; the final freight is confirmed when the order ships.` };
}

/** A delivery zip the customer gave ("deliver to 34205", "zip code 60176"). "" when none or more than one. */
export function statedZip(words: string): string {
  const hits = new Set<string>();
  const add = (z: string) => { if (z !== SHIP_ORIGIN_ZIP && !/000$/.test(z)) hits.add(z); };
  for (const line of String(words || "").split(/\r?\n/)) {
    for (const m of line.matchAll(/\b[A-Z]{2}\s+(\d{5})(?:-\d{4})?\b/g)) add(m[1]);
    if (/\b(zip(\s*code)?|ship(ping|ped|s)?|deliver(y|ed|ing)?|freight)\b/i.test(line))
      for (const m of line.matchAll(/(?<![\d$,.])(\d{5})(?:-\d{4})?(?![\d,]|\s*(?:pouch|bag|label|unit|piece|pcs|strip|impression|roll|each))/gi)) add(m[1]);
  }
  return hits.size === 1 ? [...hits][0] : "";
}
