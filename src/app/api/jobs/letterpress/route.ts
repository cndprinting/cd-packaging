import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { JOBS_LIVE_SINCE } from "@/lib/press-gate";
import { ROUTE_PRESSES, ROUTE_ROLES, STATUS_ROLES, taskList } from "@/lib/routing";
import { NOT_FM_HISTORY } from "@/lib/fm-history";
import { isLiveUser, isTestJob } from "@/lib/test-mode";
import { MACHINE_SCHEDULES, plateDay } from "@/lib/machine-schedules";

// Darrin's letterpress schedule (12/10/26): his FileMaker screen on the Jobs page, one row per
// job, with the gluer and die cutter picked right in the row. It writes the same fields as Plant
// routing and the machine schedules, so the Schedule page and the printouts follow.
// GET  -> { rows, addable, canEdit }
// POST { jobId, action: "set", side: "glue" | "die", machine? | seq? | day? | amount? }
//      { jobId, action: "add" | "remove" }
//      { jobId, action: "due", dueDate } -> the job's own due date (Darrin 12/16/26)
const codes = (kind: string) => MACHINE_SCHEDULES.filter((m) => m.kind === kind).map((m) => m.code);
const SIDE = { glue: { field: "gluerCode", codes: codes("gluer") }, die: { field: "dieCutterCode", codes: codes("diecutter") } };
const onSchedule = (j: any) => taskList(j.routeTasks).includes("letterpress") || !!j.dieCutterCode || !!j.gluerCode || ["Diecut", "GLUE"].includes(j.routeStatus || "") || ["Ltr Press", "Glue"].includes(j.pressAssignment || "");

export async function GET() {
  const session = await getSession();
  if (!session || !STATUS_ROLES.includes(session.role)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const prisma: any = (await import("@/lib/prisma")).default;
  if (!prisma) return NextResponse.json({ error: "Database not available" }, { status: 500 });
  const jobs = await prisma.job.findMany({
    where: {
      ...(isLiveUser(session) ? { isTest: false } : {}), archivedAt: null, createdAt: { gte: JOBS_LIVE_SINCE },
      status: { notIn: ["PACKED", "SHIPPED", "DELIVERED", "INVOICED"] },
      AND: [NOT_FM_HISTORY, { OR: [{ routeStatus: null }, { routeStatus: { notIn: ["COMP", "DEL"] } }] }],
    },
    include: { order: { select: { company: { select: { name: true } } } } }, orderBy: { createdAt: "desc" },
  });
  const orders: any[] = jobs.length ? await prisma.scheduleOrder.findMany({ where: { jobId: { in: jobs.map((j: any) => j.id) } } }) : [];
  const ymd = (d: any) => (d ? new Date(d).toISOString().slice(0, 10) : null);
  const block = (jobId: string, code: string | null) => {
    const o = code ? orders.find((x) => x.jobId === jobId && x.machineCode === code) : null;
    return { machine: code || null, seq: o?.seq ?? null, day: ymd(o?.runDate), amount: o?.amount ?? null };
  };
  const pressCodes = codes("press");
  const base = (j: any) => ({ id: j.id, jobNumber: j.jobNumber, customer: j.order?.company?.name || "", name: j.name, isTest: isTestJob(j), test: /^QA-/i.test(j.jobNumber || "") });
  const rows = jobs.filter(onSchedule).map((j: any) => ({
    ...base(j), quantity: j.quantity || 0, dueDate: ymd(j.dueDate), entered: ymd(j.enteredDate || j.createdAt), routeStatus: j.routeStatus || null,
    press: (ROUTE_PRESSES.find(([k]) => k === j.pressAssignment)?.[1] || j.pressAssignment || "").replace(/ \(\d+\)$/, "") || null,
    pressDay: pressCodes.includes(j.pressAssignment) ? block(j.id, j.pressAssignment).day : null,
    dieNumber: j.dieNumber || "",
    glue: block(j.id, j.gluerCode), die: block(j.id, j.dieCutterCode),
    // Ours until he types over it: impressions = quantity / # up.
    impressions: j.quantity && j.numberUp > 0 ? Math.ceil(j.quantity / j.numberUp) : null,
  }));
  const addable = jobs.filter((j: any) => !onSchedule(j)).map(base);
  return NextResponse.json({ rows, addable, canEdit: ROUTE_ROLES.includes(session.role) });
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session || !ROUTE_ROLES.includes(session.role)) return NextResponse.json({ error: "The plant manager sets this schedule" }, { status: 403 });
  const prisma: any = (await import("@/lib/prisma")).default;
  if (!prisma) return NextResponse.json({ error: "Database not available" }, { status: 500 });
  const b = await request.json().catch(() => ({}));
  const job = await prisma.job.findUnique({ where: { id: String(b.jobId || "") }, select: { id: true, orderId: true, jobNumber: true, dueDate: true, routeTasks: true, dieCutterCode: true, gluerCode: true, routeStatus: true, pressAssignment: true } });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  const bad = (error: string) => NextResponse.json({ error }, { status: 400 });
  const ok = () => NextResponse.json({ ok: true });
  const log = (what: string) => prisma.activityLog.create({ data: { orderId: job.orderId, userId: session.id, action: "ROUTED", details: `${job.jobNumber}: ${what} by ${session.name} (Letterpress)` } }).catch(() => {});
  const tasks = taskList(job.routeTasks);
  const withTask = JSON.stringify([...new Set([...tasks, "letterpress"])]);

  if (b.action === "due") {
    const v = String(b.dueDate || "");
    const to = new Date(`${v}T00:00:00.000Z`);
    if (!/^20\d{2}-\d{2}-\d{2}$/.test(v) || isNaN(+to) || to.toISOString().slice(0, 10) !== v) return bad("That's not a date");
    const was = job.dueDate ? new Date(job.dueDate).toISOString().slice(0, 10) : "none";
    if (was === v) return ok();
    await prisma.job.update({ where: { id: job.id }, data: { dueDate: to } });
    await log(`due date changed from ${was} to ${v}`);
    return ok();
  }
  if (b.action === "add") {
    await prisma.job.update({ where: { id: job.id }, data: { routeTasks: withTask } });
    await log("added to letterpress");
    return ok();
  }
  if (b.action === "remove") {
    if (["Diecut", "GLUE"].includes(job.routeStatus || "")) return bad(`${job.jobNumber} has status ${job.routeStatus}. Change the status first.`);
    if (["Ltr Press", "Glue"].includes(job.pressAssignment || "")) return bad(`${job.jobNumber} has press ${job.pressAssignment}. Change the press first.`);
    await prisma.$transaction([
      prisma.job.update({ where: { id: job.id }, data: { routeTasks: JSON.stringify(tasks.filter((x) => x !== "letterpress")), dieCutterCode: null, gluerCode: null } }),
      prisma.scheduleOrder.deleteMany({ where: { jobId: job.id, machineCode: { in: [...SIDE.glue.codes, ...SIDE.die.codes] } } }),
    ]);
    await log("taken off letterpress");
    return ok();
  }
  const side = b.side === "glue" ? SIDE.glue : b.side === "die" ? SIDE.die : null;
  if (b.action !== "set" || !side) return bad("Nothing to change");
  const now: string | null = job[side.field];

  if ("machine" in b) {
    const next = b.machine ? String(b.machine) : null;
    if (next && !side.codes.includes(next)) return bad("Pick a machine from the list");
    if (next === now) return ok();
    // Moving machines keeps the day, order and count; clearing the machine clears them.
    const old = now ? await prisma.scheduleOrder.findUnique({ where: { machineCode_jobId: { machineCode: now, jobId: job.id } } }) : null;
    await prisma.$transaction([
      prisma.job.update({ where: { id: job.id }, data: { [side.field]: next, routeTasks: withTask } }),
      prisma.scheduleOrder.deleteMany({ where: { jobId: job.id, machineCode: { in: side.codes } } }),
      ...(next && old ? [prisma.scheduleOrder.create({ data: { machineCode: next, jobId: job.id, position: 9999, seq: old.seq, runDate: old.runDate, amount: old.amount, updatedBy: session.name } })] : []),
    ]);
    await log(`${b.side === "glue" ? "gluer" : "die cutter"} ${next ? MACHINE_SCHEDULES.find((m) => m.code === next)?.name : "cleared"}`);
    return ok();
  }
  if (!now) return bad("Pick the machine first");
  const data: any = {};
  const int = (v: unknown, max: number) => { if (v === null || v === "") return null; const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= max ? n : undefined; };
  if ("seq" in b) { data.seq = int(b.seq, 99); if (data.seq === undefined) return bad("The order is a number from 1 to 99"); }
  if ("amount" in b) { data.amount = int(b.amount, 99_999_999); if (data.amount === undefined) return bad("Type a whole number"); }
  if ("day" in b) {
    if (b.day && !(/^20\d{2}-\d{2}-\d{2}$/.test(String(b.day)) && !isNaN(+plateDay(String(b.day))))) return bad("That's not a date");
    data.runDate = b.day ? plateDay(String(b.day)) : null;
  }
  if (!Object.keys(data).length) return bad("Nothing to change");
  data.updatedBy = session.name;
  await prisma.scheduleOrder.upsert({ where: { machineCode_jobId: { machineCode: now, jobId: job.id } }, create: { machineCode: now, jobId: job.id, position: 9999, ...data }, update: data });
  return ok();
}
