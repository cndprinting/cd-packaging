// Formatted ticket text (Carrie 12/7/26): select words in a ticket box, right-click,
// pick a size, bold/italic/underline, or a color, like FileMaker. Stored inside the
// same text field as inline tags so nothing else changes:
//   [f b i u s=l c=d00000]words[/f]
// b/i/u = bold/italic/underline, s = l (large) | x (extra large), c = hex color.
// Tags never span lines. Old line prefixes still work: ** = red line, ## = large line.

export type Run = { text: string; b?: boolean; i?: boolean; u?: boolean; s?: "l" | "x"; c?: string };

const TAG = /\[f((?: [a-z](?:=[0-9a-z]+)?)*)\]([\s\S]*?)\[\/f\]/g;

/** One line of markup into runs. */
export function parseLine(line: string): Run[] {
  const runs: Run[] = [];
  let last = 0;
  for (const m of line.matchAll(TAG)) {
    if (m.index! > last) runs.push({ text: line.slice(last, m.index) });
    const r: Run = { text: m[2] };
    for (const a of m[1].trim().split(/\s+/).filter(Boolean)) {
      const [k, v] = a.split("=");
      if (k === "b" || k === "i" || k === "u") r[k] = true;
      else if (k === "s" && (v === "l" || v === "x")) r.s = v;
      else if (k === "c" && /^[0-9a-f]{6}$/i.test(v || "")) r.c = v.toLowerCase();
    }
    runs.push(r);
    last = m.index! + m[0].length;
  }
  if (last < line.length) runs.push({ text: line.slice(last) });
  return runs;
}

/** Runs back into one line of markup (adjacent runs with the same look are merged). */
export function runsToLine(runs: Run[]): string {
  const merged: Run[] = [];
  for (const r of runs) {
    if (!r.text) continue;
    const p = merged[merged.length - 1];
    if (p && !!p.b === !!r.b && !!p.i === !!r.i && !!p.u === !!r.u && p.s === r.s && p.c === r.c) p.text += r.text;
    else merged.push({ ...r });
  }
  return merged.map((r) => {
    const attrs = [r.b && "b", r.i && "i", r.u && "u", r.s && `s=${r.s}`, r.c && `c=${r.c}`].filter(Boolean);
    return attrs.length ? `[f ${attrs.join(" ")}]${r.text}[/f]` : r.text;
  }).join("");
}

/** The words only, for lists, emails and anywhere that shows plain text. */
export const stripRich = (v: string | null | undefined) => String(v ?? "").replace(/\[f(?: [a-z](?:=[0-9a-z]+)?)*\]/g, "").replace(/\[\/f\]/g, "");

export const hasRich = (v: string | null | undefined) => /\[f(?: [a-z](?:=[0-9a-z]+)?)*\]/.test(String(v ?? ""));

export const SIZE_EM: Record<string, number> = { l: 1.35, x: 1.7 };

/** Inline CSS for a run (React style object). */
export function runStyle(r: Run): Record<string, string | number> {
  const s: Record<string, string | number> = {};
  if (r.b) s.fontWeight = 800;
  if (r.i) s.fontStyle = "italic";
  if (r.u) s.textDecoration = "underline";
  if (r.s) s.fontSize = `${SIZE_EM[r.s]}em`;
  if (r.c) s.color = `#${r.c}`;
  return s;
}

/** Colors offered in the Text Color menu (FileMaker-style grid, kept to ones that print well). */
export const TEXT_COLORS: [string, string][] = [
  ["000000", "Black"], ["434343", "Dark gray"], ["808080", "Gray"], ["d00000", "Red"], ["ff4d00", "Red orange"],
  ["ff9900", "Orange"], ["b8860b", "Dark gold"], ["e6c200", "Gold"], ["7a5230", "Brown"], ["006400", "Dark green"],
  ["00a000", "Green"], ["008080", "Teal"], ["00a3d9", "Sky blue"], ["0050d0", "Blue"], ["000080", "Navy"],
  ["5b2a86", "Purple"], ["9b30d9", "Violet"], ["e0218a", "Pink"], ["8b0000", "Dark red"], ["c71585", "Magenta"],
];

// Formatting for the other ticket boxes (Carrie 12/7/26: "we utilize it everywhere on the ticket").
// Fields like Contact, PO, Due date or Die # are used all over Godzilla (invoices, emails, die
// lookups), so their words stay plain in the field and the look is kept beside them in
// Job.ticketFormat { field: markup }. The look shows while the words still match; a box that
// was formatted as a whole keeps its look when the words change (e.g. a red due date).

/** The look of a box formatted as a whole (one run), or null. */
export function wholeLook(markup: string | null | undefined): Omit<Run, "text"> | null {
  const lines = String(markup ?? "").split(/\r?\n/);
  if (lines.length !== 1) return null;
  const runs = parseLine(lines[0]);
  if (runs.length !== 1 || !(runs[0].b || runs[0].i || runs[0].u || runs[0].s || runs[0].c)) return null;
  const { text: _t, ...look } = runs[0];
  return look;
}

/** The markup to show for a box's current words: its saved formatting if it still fits, else plain. */
export function lookFor(markup: string | null | undefined, text: string): string {
  const m = String(markup ?? "");
  if (!m || !text) return text;
  if (stripRich(m) === text) return m;
  const look = wholeLook(m);
  return look ? text.split(/\r?\n/).map((l) => runsToLine([{ ...look, text: l }])).join("\n") : text;
}
