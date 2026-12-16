// Paper purchase orders (Darrin 12/16/26): the same fields as the paper inventory list, so the
// pre-press cutter can receive the paper and cut it. Paper is priced per 1,000 sheets.
// Paper lines carry perM: true; every other PO line stays qty x unit cost.
export const PAPER_LINES = 12;
export const PAPER_KINDS = ["C/1/S", "C/2/S", "Uncoated", "Gloss", "Dull", "Synth", "Kraft", "ENV", "NCR", "FlySht", "E-Flute", "Label", "Clear Bag", "Magnet"];
export const PAPER_TYPES = ["Text", "Cover", "Board", "ENV", "E-Flute", "Clear Bag", "GC1", "Kraft", "Magnet", "Vinyl"];

/** 200 sheets x $188.70 per M / 1,000 = $37.74 */
export const paperAmount = (qty: number, perM: number) => Math.round(Math.round(qty * perM * 10000) / 10000000 * 100) / 100;

/* eslint-disable @typescript-eslint/no-explicit-any */
export const isPaperPo = (po: any) => Array.isArray(po?.lines) && po.lines.some((l: any) => l?.perM);

/** Paper quantities are whole sheets. Typing .200 for 200 (the old workaround) would order nothing. */
export function paperError(lines: any): string | null {
  const rows = (Array.isArray(lines) ? lines : []).filter((l: any) => l?.perM);
  for (const l of rows) {
    const q = String(l.qty ?? "").trim();
    if (q && !/^\d{1,3}(,\d{3})+$|^\d+$/.test(q)) return `Paper quantity is the number of sheets, with no decimal point: 200, not ${q}. Godzilla divides by 1,000 for you.`;
    if (!q && (l.description || l.size || l.unitCost)) return "Type the number of sheets on each paper line.";
  }
  return null;
}
