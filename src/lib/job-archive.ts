import { NextResponse } from "next/server";
import { staffSession, denied } from "@/lib/api-guard";
import { repCanJob, notYours } from "@/lib/rep-scope";

// Cancel & archive a job ticket (Suzanne, company demo 12/4/26): nothing is deleted.
// The ticket drops off Jobs, the schedules, Darrin's routing list and Shipping, and is
// still found in Previous Jobs marked Cancelled. Restoring puts it back as it was.
export const ARCHIVE_ROLES = ["OWNER", "GM", "ADMIN", "CSR", "PRODUCTION_MANAGER", "SENIOR_PLANT_MANAGER"];

export async function archiveJob(id: string, reasonRaw: string, restore = false) {
  const session = await staffSession();
  if (!session) return denied();
  if (!ARCHIVE_ROLES.includes(session.role)) return NextResponse.json({ error: "Only CSRs, the plant managers and owners cancel tickets." }, { status: 403 });
  const prisma: any = (await import("@/lib/prisma")).default;
  if (!prisma) return NextResponse.json({ error: "Database not configured" }, { status: 500 });
  const job = await prisma.job.findUnique({ where: { id }, select: { id: true, jobNumber: true, name: true, orderId: true, archivedAt: true } });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  if (!(await repCanJob(prisma, session, id))) return notYours();
  const reason = String(reasonRaw || "").trim().slice(0, 500);
  if (!restore && !reason) return NextResponse.json({ error: "Why is it cancelled? (a few words)" }, { status: 400 });
  const data = restore ? { archivedAt: null, archivedBy: null, archivedReason: null } : { archivedAt: new Date(), archivedBy: session.name, archivedReason: reason };
  await prisma.job.update({ where: { id }, data });
  await prisma.activityLog.create({ data: { orderId: job.orderId, userId: session.id, action: restore ? "JOB_RESTORED" : "JOB_ARCHIVED", details: restore ? `Restored job ${job.jobNumber} by ${session.name}` : `Cancelled and archived job ${job.jobNumber}: ${reason} (${session.name})` } }).catch(() => {});
  return NextResponse.json({ ok: true, archived: !restore });
}
