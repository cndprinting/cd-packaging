// How many running sheets come out of one parent sheet (Carrie 12/1/26):
// 23 x 35 parent, 11.5 x 17.5 running size -> 4 out. Tries both ways round.
const dims = (s: string | null | undefined): [number, number] | null => {
  const m = String(s || "").match(/(\d+(?:\.\d+)?)\s*[xX×]\s*(\d+(?:\.\d+)?)/);
  return m ? [parseFloat(m[1]), parseFloat(m[2])] : null;
};
export function sheetsOut(parent: string | null | undefined, running: string | null | undefined): number | null {
  const p = dims(parent), r = dims(running);
  if (!p || !r || !r[0] || !r[1]) return null;
  const e = 1e-6;
  const n = Math.max(Math.floor(p[0] / r[0] + e) * Math.floor(p[1] / r[1] + e), Math.floor(p[0] / r[1] + e) * Math.floor(p[1] / r[0] + e));
  return n > 0 ? n : null;
}
/** The "# out" for a stock row: what the CSR typed, else worked out from the job's running size. */
export const stockOut = (row: { out?: string; size?: string } | null | undefined, runningSize?: string | null): string =>
  String(row?.out || "").trim() || String(sheetsOut(row?.size, runningSize) ?? "");
