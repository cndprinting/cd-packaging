// Standard technical answers for rollstock quotes, from Nitay's structure sheet
// (rollstock_tech_specs.md, 12/28/26). Fixed wording, never AI wording.
// The barrier numbers are TYPICAL values for the layer type, not measured on our laminate, so
// they always go out with the "typical values; certified data sheet ships with samples" line.
// Replace them with vendor numbers as Darrin collects the film data sheets.
import type { FlexSpec } from "@/lib/flex-staff-quote";

type Tech = { layers: string; total: string; otr: string; wvtr: string; gsm: number };

export const FLEX_TECH: Record<string, Tech> = {
  matte_barrier: { layers: "12 µ matte PET / 12 µ metallized PET / 89 µ (3.5 mil) LLDPE", total: "about 113 µ (4.5 mil)", otr: "0.05", wvtr: "0.04", gsm: 115 },
  gloss_barrier: { layers: "12 µ gloss PET / 12 µ metallized PET / 89 µ (3.5 mil) LLDPE", total: "about 113 µ (4.5 mil)", otr: "0.05", wvtr: "0.04", gsm: 115 },
  soft_touch_barrier: { layers: "14 µ soft-touch PET / 12 µ metallized PET / 100 µ (4 mil) LLDPE", total: "about 126 µ (5 mil)", otr: "0.05", wvtr: "0.04", gsm: 130 },
  clear_barrier_matte: { layers: "12 µ matte PET / 12 µ AlOx-coated PET / 89 µ (3.5 mil) LLDPE", total: "about 113 µ (4.5 mil)", otr: "0.03 to 0.1", wvtr: "0.03 to 0.1", gsm: 115 },
  clear_barrier_gloss: { layers: "12 µ gloss PET / 12 µ AlOx-coated PET / 89 µ (3.5 mil) LLDPE", total: "about 113 µ (4.5 mil)", otr: "0.03 to 0.1", wvtr: "0.03 to 0.1", gsm: 115 },
  clear_pe: { layers: "12 µ gloss PET / 89 µ (3.5 mil) LLDPE", total: "about 101 µ (4 mil)", otr: "5 to 8", wvtr: "0.4 to 0.6", gsm: 100 },
  white_pe: { layers: "12 µ PET / 75 µ (3 mil) white LLDPE", total: "about 87 µ (3.4 mil)", otr: "5 to 8", wvtr: "0.4 to 0.6", gsm: 90 },
};

// Nitay's wording, word for word.
export const FDA_WORDING = "All layers comply with FDA 21 CFR 177.1630 (polyethylene terephthalate) and 21 CFR 177.1520 (olefin polymers) for direct food contact. A compliance letter for the finished laminate and the film suppliers' letters of guarantee are provided with the first order, or earlier on request.";
export const SEAL_WORDING = "The LLDPE sealant initiates at about 110 °C and seals cleanly through 160 °C, so machines set up for PET/PE or PET/foil/PE structures run it without changes.";
export const ROLL_WORDING = "76 mm (3\") standard. A 70 mm or 152 mm (6\") core is available on request at no charge.";
export const barrierWording = (t: Tech) =>
  `Typical values for this structure are OTR ${t.otr} cc/100 in²/day and WVTR ${t.wvtr} g/100 in²/day. The film manufacturer's certified data sheet ships with your samples.`;

/** For the salesperson and Nitay only, never the customer. */
export const TECH_REP_NOTE = "Gauge option: any structure can run 50 µ LLDPE (about 75 µ total) for light-film machines at about $0.005 less per impression, or 100 µ LLDPE for pet food or sharp products at about $0.005 more.";

/** The roll weight the customer stated ("25 kg rolls", "rolls of 40 lb"), in kg. 0 when they gave none. */
export function statedRollKg(words: string): number {
  const w = String(words || "");
  const m = w.match(/(\d+(?:\.\d+)?)\s*-?\s*(kg|kilos?|kilograms?|lbs?|pounds?)\b[^.\n]{0,12}\brolls?\b/i)
    || w.match(/\brolls?\s+(?:of|at|weighing|around|about|up to|max(?:imum)?)\s+(?:about\s+|around\s+)?(\d+(?:\.\d+)?)\s*-?\s*(kg|kilos?|kilograms?|lbs?|pounds?)\b/i);
  if (!m) return 0;
  const n = parseFloat(m[1]);
  if (!(n > 0) || n > 2000) return 0;
  return /^(lb|pound)/i.test(m[2]) ? n * 0.4536 : n;
}

/** Nitay's formula: roll_kg x 1000 / (web_m x repeat_m x gsm). */
export function impressionsPerRoll(rollKg: number, slitWidthIn: number, cutoffIn: number, gsm: number): number {
  const area = slitWidthIn * 0.0254 * cutoffIn * 0.0254;
  return area > 0 && gsm > 0 ? (rollKg * 1000) / (area * gsm) : 0;
}

/**
 * The technical paragraph for a rollstock quote, one per film in the quote. Empty when nothing
 * priced is rollstock. `words` is what the customer wrote, read only for a stated roll weight.
 */
export function rollstockTech(specs: FlexSpec[], words = ""): string[] {
  const rolls = specs.filter((s) => s.product === "rollstock" && FLEX_TECH[s.structure]);
  const seen = new Set<string>();
  const out: string[] = [];
  const kg = statedRollKg(words);
  for (const s of rolls) {
    if (seen.has(s.structure)) continue;
    seen.add(s.structure);
    const t = FLEX_TECH[s.structure];
    const lines = [
      "Film details:",
      `Structure, outside to inside: ${t.layers}, ${t.total} total.`,
      `Barrier: ${barrierWording(t)}`,
      `Sealing: ${SEAL_WORDING}`,
      `Core: ${ROLL_WORDING}`,
    ];
    const per = kg ? impressionsPerRoll(kg, s.slit_width_in || 0, s.cutoff_in || 0, t.gsm) : 0;
    if (per >= 100) {
      const stated = /\d+(?:\.\d+)?\s*-?\s*(lb|pound)/i.test(words) && Math.abs(kg / 0.4536 - Math.round(kg / 0.4536)) < 0.01 ? `${Math.round(kg / 0.4536)} lb` : `${kg} kg`;
      lines.push(`Roll yield: about ${(Math.round(per / 100) * 100).toLocaleString("en-US")} impressions per ${stated} roll.`);
    }
    lines.push(`Food contact: ${FDA_WORDING}`);
    out.push(lines.join("\n"));
  }
  return out;
}
