// A job follows its shipments (Benjy 11/19/26; linking and undo OK'd by Shayla 12/16/26).
//  - A whole shipment going out takes the job off WIP. The status it had is kept on the job.
//  - Putting that shipment back to "To ship" puts the job back where it was.
//  - A shipment typed with a job number before the job was in Godzilla is linked when the job is entered.
import { jobTallies } from "@/lib/shipping-server";

/* eslint-disable @typescript-eslint/no-explicit-any */
const OUT = ["PICKED_UP", "IN_TRANSIT", "DELIVERED"];
const DONE = ["SHIPPED", "DELIVERED", "INVOICED"];

/** A whole shipment is out: move its job to Shipped / Delivered. Never moves a job backwards. */
export async function jobFollowsShipment(prisma: any, s: { jobId: string | null; status: string; isPartial: boolean; kind?: string | null }) {
  if (!s.jobId || (s.kind || "job") !== "job" || s.isPartial || !OUT.includes(s.status)) return;
  const job = await prisma.job.findUnique({ where: { id: s.jobId }, select: { status: true } });
  const to = s.status === "DELIVERED" ? "DELIVERED" : "SHIPPED";
  if (!job || DONE.indexOf(job.status) >= DONE.indexOf(to)) return;
  await prisma.job.update({ where: { id: s.jobId }, data: { status: to, ...(DONE.includes(job.status) ? {} : { statusBeforeShip: job.status }) } });
}

/** A shipment was put back (Delivered by mistake): the job goes back too, unless another whole
 *  shipment still has it out, it's already invoiced, or a person moved it rather than a shipment. */
export async function jobUndoShipment(prisma: any, jobId: string | null, by: { id: string; name: string }) {
  if (!jobId) return;
  const job = await prisma.job.findUnique({ where: { id: jobId }, select: { status: true, statusBeforeShip: true, orderId: true, jobNumber: true } });
  if (!job || !job.statusBeforeShip || !["SHIPPED", "DELIVERED"].includes(job.status)) return;
  const whole = await prisma.shipment.findMany({ where: { jobId, kind: "job", isPartial: false, status: { not: "PREPARING" } }, select: { status: true } });
  const to = whole.some((x: any) => x.status === "DELIVERED") ? "DELIVERED" : whole.length ? "SHIPPED" : job.statusBeforeShip;
  if (to === job.status) return;
  await prisma.job.update({ where: { id: jobId }, data: { status: to, ...(whole.length ? {} : { statusBeforeShip: null }) } });
  await prisma.activityLog.create({ data: { orderId: job.orderId, userId: by.id, action: "JOB_UPDATED", details: `${job.jobNumber} back to ${to} because its shipment was put back by ${by.name}` } }).catch(() => {});
}

/** Shipments typed with this job's number before the job existed: link them, then let the job follow.
 *  Same customer only, so a mistyped number can't attach someone else's shipment. */
export async function linkShipmentsToJob(prisma: any, jobId: string): Promise<string[]> {
  const job = await prisma.job.findUnique({ where: { id: jobId }, select: { id: true, jobNumber: true, isTest: true, customerPO: true, order: { select: { companyId: true, poNumber: true } } } });
  if (!job?.jobNumber || job.isTest) return [];
  const loose = (await prisma.shipment.findMany({ where: { jobId: null, jobNumber: { contains: job.jobNumber, mode: "insensitive" } }, select: { id: true, shipmentNumber: true, jobNumber: true, companyId: true, poNumber: true, status: true, isPartial: true, kind: true }, orderBy: { createdAt: "asc" } }))
    .filter((s: any) => s.jobNumber.trim().toUpperCase() === job.jobNumber.toUpperCase() && (!s.companyId || !job.order?.companyId || s.companyId === job.order.companyId));
  if (!loose.length) return [];
  const po = job.customerPO || job.order?.poNumber || null;
  for (const s of loose) await prisma.shipment.update({ where: { id: s.id }, data: { jobId, jobNumber: job.jobNumber, ...(!s.poNumber && po ? { poNumber: po } : {}), ...(!s.companyId && job.order?.companyId ? { companyId: job.order.companyId } : {}) } });
  // Nobody could tell it was a partial before the job was here. Short of the order counts as a
  // partial, the same as on a new shipment, so a job with more to ship never drops off WIP.
  const short = ((await jobTallies(prisma, [jobId])).get(jobId)?.remaining || 0) > 0;
  for (const s of loose.filter((x: any) => (x.kind || "job") === "job")) {
    if (short && !s.isPartial) await prisma.shipment.update({ where: { id: s.id }, data: { isPartial: true } });
    await jobFollowsShipment(prisma, { ...s, jobId, isPartial: s.isPartial || short });
  }
  return loose.map((s: any) => s.shipmentNumber);
}
