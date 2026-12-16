// "# UP" on the ticket. A plain number drives the impressions math; on books the CSRs type pages or
// versions there ("1-4"), which used to save as 14 (Kelsey 12/16/26). Words live in upText, and
// numberUp stays empty then, so nothing is ever calculated from a page range.
/* eslint-disable @typescript-eslint/no-explicit-any */
export const upShown = (r: any): string => String(r?.upText ?? (r?.numberUp || ""));
export const upData = (v: unknown): { numberUp: number | null; upText: string | null } => {
  const t = String(v ?? "").trim().slice(0, 40);
  if (!t || t === "0") return { numberUp: null, upText: null };
  return /^\d{1,6}$/.test(t) ? { numberUp: Number(t), upText: null } : { numberUp: null, upText: t };
};
