// What a ticket or shipment line really adds up to (Shayla 12/15/26, Florida Nutrition 263588).
// CSRs write "5,100 EA 3 MR-1, MR-2, MR-3" (5,100 of each of 3 versions) and, when the
// ticket runs out of lines, tack more on the end: "28,150 MR-1 / 16,250 MR-2".
// Client-safe: no imports.

/** "EA OF 3 VERS.", "EA 4 MR-...", "EACH OF 3 VERSIONS" -> 3, 4, 3. Otherwise 1. */
export function versionsIn(description: string | null | undefined): number {
  const d = String(description || "");
  const m = d.match(/\bEA(?:CH)?\.?\s*(?:OF\s*)?(\d{1,2})\b(?![\d,.]|\s*(?:BX|BOX|PK|PACK|CT|OZ|LB|ML|IN\b|UP\b|X\b|["'@%]))/i) || d.match(/\b(\d{1,2})\s*VERS(?:IONS?)?\.?\s*EA(?:CH)?\b/i)
    // "BUSINESS CARDS PER 2 NAMES" (Shayla 12/15/26, job 263664). Not "X2 NAMES": on 263604-D that meant 500 total, 250 a name.
    || d.match(/\bPER\s*(\d{1,2})\s*(?:NAMES?|VERS(?:IONS?)?|KINDS?|TYPES?|DESIGNS?|SKUS?)\b/i);
  const n = m ? Number(m[1]) : 1;
  return n >= 2 && n <= 40 ? n : 1;
}

/** Extra quantities tacked onto the description after a slash: "/ 16,250 MR-30332". */
export function extraQtyIn(description: string | null | undefined): number {
  let t = 0;
  for (const m of String(description || "").matchAll(/\/(?:\s*(\d{1,3}(?:,\d{3})+)|\s+(\d{3,7}))\s+(?=[A-Za-z])/g)) t += Number((m[1] || m[2]).replace(/,/g, "")) || 0;
  return t;
}

/** The line's full count: quantity x versions, plus any extra quantities in the description. */
export function lineQty(quantity: number | string | null | undefined, description?: string | null): number {
  const q = Number(String(quantity ?? "").replace(/,/g, "")) || 0;
  if (!q) return 0;
  return q * versionsIn(description) + extraQtyIn(description);
}

export const linesQty = (lines: { quantity: number | string | null; description?: string | null }[] | null | undefined) => (lines || []).reduce((t, l) => t + lineQty(l.quantity, l.description), 0);
