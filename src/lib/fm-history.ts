// 2026 FileMaker history (Benjy 12/2/26). Every 2026 job was loaded from Darrin's
// FileMaker export as a completed job: source "filemaker", status INVOICED. Those rows
// are history, so they stay off the working lists (jobs board, dashboard, reports) and
// show under "2026 FileMaker history" and in search. A loaded job that gets reopened
// (status changed) behaves like any other job.
export const FM_SOURCE = "filemaker";
/** Prisma where: everything except loaded history. Spelled out as an OR because source is null on Godzilla-made jobs. */
export const NOT_FM_HISTORY = { OR: [{ source: null }, { source: { not: FM_SOURCE } }, { status: { not: "INVOICED" as any } }] };
/** Prisma where: only loaded history. */
export const IS_FM_HISTORY = { source: FM_SOURCE, status: "INVOICED" as any };
export const isFmHistory = (j: { source?: string | null; status?: string | null } | null | undefined) => !!j && j.source === FM_SOURCE && j.status === "INVOICED";
