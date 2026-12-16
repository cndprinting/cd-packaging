// Darrin's schedules (11/18/26). Built from his routing: the press he picked,
// the die cutter and gluer for letterpress jobs, the production checkboxes, and
// the job status. Plating is his nightly hand pick of what prints tomorrow.
// He sets the order; the floor gets a printout (no screens at the machines yet).
import { stripRich } from "@/lib/rich-text";
import { JOBS_LIVE_SINCE } from "@/lib/press-gate";

type Kind = "press" | "diecutter" | "gluer" | "task" | "status" | "plating";
// His FileMaker list, confirmed 11/18. Hand Bindery stays in his Excel.
export const MACHINE_SCHEDULES: { code: string; name: string; kind: Kind; task?: string; status?: string }[] = [
  { code: "PLATING", name: "Plating", kind: "plating" },
  { code: "KOM-0172", name: "Press 0172", kind: "press" },
  { code: "KOM-0153", name: "Press 0153", kind: "press" },
  { code: "STATUS-DIG", name: "Digital", kind: "status", status: "DIG" },
  { code: "STATUS-BND", name: "Bindery", kind: "status", status: "BND" },
  { code: "YOCO-85E", name: "Yoco 85e", kind: "diecutter" },
  { code: "YOCO-85T", name: "Yoco 85t", kind: "diecutter" },
  { code: "KLUGE-01", name: "Kluge", kind: "diecutter" },
  { code: "HEID-01", name: "Heidelberg", kind: "diecutter" },
  { code: "VEGA-01", name: "Vega gluer", kind: "gluer" },
  { code: "OMNI-FOLD", name: "Omni gluer", kind: "gluer" },
  { code: "TASK-FOLDING", name: "Folder", kind: "task", task: "folding" },
  { code: "TASK-STITCHING", name: "Stitcher", kind: "task", task: "stitching" },
  { code: "TASK-SECAP", name: "SeCap", kind: "task", task: "secap" },
  { code: "TASK-INSERTER", name: "Inserter", kind: "task", task: "inserter" },
];
const PRESS_CODES = MACHINE_SCHEDULES.filter((m) => m.kind === "press").map((m) => m.code);
// Darrin 12/14/26: press schedules (presses, plating, digital) print Schedule notes; the rest print his Notes.
const PRESS_SIDE = new Set(MACHINE_SCHEDULES.filter((m) => m.kind === "press" || m.kind === "plating" || m.code === "STATUS-DIG").map((m) => m.code));
const FIELD: Record<string, string> = { press: "pressAssignment", diecutter: "dieCutterCode", gluer: "gluerCode" };
// A job leaves a list once it's past that step.
const FLOW = ["ARTWORK_RECEIVED", "STRUCTURAL_DESIGN", "PROOFING", "CUSTOMER_APPROVAL", "PREPRESS", "PLATING", "MATERIALS_ORDERED", "MATERIALS_RECEIVED", "SCHEDULED", "PRINTING", "COATING_FINISHING", "DIE_CUTTING", "GLUING_FOLDING", "QA", "PACKED", "SHIPPED", "DELIVERED", "INVOICED"];
// Bindery steps have no status of their own, so they stay on until QA / packed.
// Digital and Bindery follow Darrin's status (one per job; he changes it as it moves).
const DONE_AFTER: Record<Kind, string> = { press: "PRINTING", diecutter: "DIE_CUTTING", gluer: "GLUING_FOLDING", task: "GLUING_FOLDING", status: "QA", plating: "PRINTING" };
const stillOpen = (status: string, kind: Kind) => FLOW.indexOf(status) <= FLOW.indexOf(DONE_AFTER[kind]);

/** Tomorrow's date in Florida, as YYYY-MM-DD: what Darrin plates tonight. */
export function tomorrowET(): string {
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" }));
  now.setDate(now.getDate() + 1);
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
export const plateDay = (d: string) => new Date(`${d}T00:00:00.000Z`);

export async function machineSchedules(prisma: any, codes?: string[], opts: { plateDate?: string } = {}) {
  const list = MACHINE_SCHEDULES.filter((m) => !codes?.length || codes.includes(m.code));
  const plateDate = /^\d{4}-\d{2}-\d{2}$/.test(opts.plateDate || "") ? opts.plateDate! : tomorrowET();
  const picks = await prisma.platePick.findMany({ where: { plateDate: plateDay(plateDate) }, select: { jobId: true } });
  const picked = new Set(picks.map((x: any) => x.jobId));
  const or: any[] = [];
  for (const m of list) {
    if (m.kind === "task") or.push({ routeTasks: { contains: `"${m.task}"` } });
    else if (m.kind === "status") or.push({ routeStatus: m.status });
    else if (m.kind === "plating") or.push({ id: { in: [...picked] } });
    else or.push({ [FIELD[m.kind]]: m.code });
  }
  // Press schedules also carry the plating checkbox, so their jobs are needed for Plating's order.
  if (list.some((m) => m.kind === "plating")) or.push({ pressAssignment: { in: PRESS_CODES } });
  const jobs = or.length ? await prisma.job.findMany({
    // A job given a machine on the Letterpress view counts even before its first status (12/10/26).
    where: { createdAt: { gte: JOBS_LIVE_SINCE }, archivedAt: null, AND: [{ OR: [{ routedAt: { not: null } }, { dieCutterCode: { not: null } }, { gluerCode: { not: null } }] }], OR: or },
    select: { id: true, jobNumber: true, name: true, quantity: true, dueDate: true, status: true, priority: true, inkFront: true, inkBack: true, foils: true, dieNumber: true, routeStatus: true, routeTasks: true, generalNotes: true, routeNote: true, pressNotes: true, pressAssignment: true, dieCutterCode: true, gluerCode: true,
      numberUp: true, upText: true, runningSize: true, imposition: true, stockDescription: true, stockLines: true, order: { select: { company: { select: { name: true } } } } } as any,
  }) : [];
  // Every machine's order + run day for these jobs (the glue date comes from the gluer's).
  const orders = jobs.length ? await prisma.scheduleOrder.findMany({ where: { jobId: { in: jobs.map((j: any) => j.id) } } }) : [];
  const posOf = (code: string) => new Map<string, number>(orders.filter((o: any) => o.machineCode === code).map((o: any) => [o.jobId as string, o.position as number]));
  const dayOf = (code: string | null | undefined, jobId: string): string | null => {
    const o: any = code ? orders.find((x: any) => x.machineCode === code && x.jobId === jobId) : null;
    return o?.runDate ? new Date(o.runDate).toISOString().slice(0, 10) : null;
  };
  const rowOf = (code: string | null | undefined, jobId: string): any => (code ? orders.find((x: any) => x.machineCode === code && x.jobId === jobId) : null);
  // Darrin's run day first (12/1/26), then his order within the day, then due date.
  const byOrder = (pos: Map<string, number>, code?: string) => (a: any, b: any) => {
    if (code) {
      const da = dayOf(code, a.id), db = dayOf(code, b.id);
      if (da !== db) return !da ? 1 : !db ? -1 : da < db ? -1 : 1;
    }
    if (code) {
      const sa = rowOf(code, a.id)?.seq ?? null, sb = rowOf(code, b.id)?.seq ?? null;
      if (sa !== sb) return sa === null ? 1 : sb === null ? -1 : sa - sb;
    }
    const pa = pos.has(a.id) ? (pos.get(a.id) as number) : 1e9, pb = pos.has(b.id) ? (pos.get(b.id) as number) : 1e9;
    if (pa !== pb) return pa - pb;
    return (a.dueDate ? +new Date(a.dueDate) : 9e15) - (b.dueDate ? +new Date(b.dueDate) : 9e15);
  };
  const onIt = (j: any, m: (typeof MACHINE_SCHEDULES)[number]) =>
    m.kind === "task" ? String(j.routeTasks || "").includes(`"${m.task}"`)
    : m.kind === "status" ? j.routeStatus === m.status
    : m.kind === "plating" ? picked.has(j.id)
    : j[FIELD[m.kind]] === m.code;
  const paper = (j: any) => {
    if (j.stockDescription) return j.stockDescription;
    const l = Array.isArray(j.stockLines) ? j.stockLines.find((x: any) => x?.description) : null;
    return l ? [l.description, l.detail].filter(Boolean).join(" ") : null;
  };
  const shape = (j: any, placed: boolean, code?: string) => ({
    id: j.id, jobNumber: j.jobNumber, name: j.name, quantity: j.quantity, dueDate: j.dueDate, status: j.status, priority: j.priority,
    customer: j.order?.company?.name || "", inks: [j.inkFront, j.inkBack].filter(Boolean).join(" / ") || null, foils: j.foils || null,
    dieNumber: j.dieNumber || null, routeStatus: j.routeStatus || null, notes: [PRESS_SIDE.has(code || "") ? j.pressNotes : j.routeNote, stripRich(j.generalNotes)].filter(Boolean).join(" · ") || null, placed,
    press: j.pressAssignment || null, plate: picked.has(j.id),
    // Operator card (Benjy 12/1/26): run day, impressions (qty / # up), sheet, paper, gluer + glue date.
    runDate: code ? dayOf(code, j.id) : null,
    numberUp: j.numberUp || null, upText: j.upText || null, impressions: rowOf(j.dieCutterCode, j.id)?.amount ?? (j.quantity ? Math.ceil(j.quantity / (j.numberUp > 0 ? j.numberUp : 1)) : null),
    seq: rowOf(code, j.id)?.seq ?? null, // the order he typed for that day
    // On a gluer: total pieces to glue, when he typed one.
    runQty: code && code === j.gluerCode ? rowOf(code, j.id)?.amount ?? null : null,
    sheetSize: j.runningSize || null, layout: j.imposition || null, paper: paper(j),
    dieCutter: j.dieCutterCode || null, gluer: j.gluerCode || null, glueDate: dayOf(j.gluerCode, j.id),
  });
  return list.map((m) => {
    const mine = jobs.filter((j: any) => onIt(j, m) && stillOpen(j.status, m.kind));
    if (m.kind === "plating") {
      // In press order: 0172's list, then 0153's, each in Darrin's order.
      const pressRank = (j: any) => { const i = PRESS_CODES.indexOf(j.pressAssignment); return i < 0 ? 99 : i; };
      mine.sort((a: any, b: any) => pressRank(a) - pressRank(b) || byOrder(posOf(a.pressAssignment || ""))(a, b));
      return { ...m, plateDate, jobs: mine.map((j: any) => shape(j, true)) };
    }
    const pos = posOf(m.code);
    mine.sort(byOrder(pos, m.code));
    return { ...m, plateDate: m.kind === "press" ? plateDate : undefined, jobs: mine.map((j: any) => shape(j, pos.has(j.id), m.code)) };
  });
}
