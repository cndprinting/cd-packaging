import { NextRequest, NextResponse } from "next/server";
import { staffSession, denied } from "@/lib/api-guard";
import { repCanJob, notYours } from "@/lib/rep-scope";
import { canPo, cleanPo, cleanPoNumber, syncLinesToPo, validPoNumber } from "@/lib/purchase-orders";
import { paperError } from "@/lib/paper-po";

// One PO: GET (with the job header for the printout), PATCH:
//   { action:"receive", actualAmount?, vendorInvoiceNumber?, receivedDate? } -> received; its job lines follow
//   { action:"reopen" }                    -> back to ordered
//   { status:"cancelled" }                 -> cancelled; its job lines go back to "needed"
//   { action:"link", serviceIds[], jobId } -> this PO also covers these lines on that job
//   { action:"unlink", serviceId }         -> this PO no longer covers that line
//   anything else                          -> edit the PO (vendor, lines, due, number, job)
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await staffSession();
  if (!session) return denied();
  const prisma: any = (await import("@/lib/prisma")).default;
  const { id } = await params;
  const po = await prisma.purchaseOrder.findUnique({ where: { id }, include: { services: { select: { id: true, category: true, description: true, estimatedCost: true } } } });
  if (!po) return NextResponse.json({ error: "PO not found" }, { status: 404 });
  if (po.jobId && !(await repCanJob(prisma, session, po.jobId))) return notYours();
  const job = po.jobId ? await prisma.job.findUnique({ where: { id: po.jobId }, select: { id: true, jobNumber: true, name: true, estimateNumber: true, repName: true, order: { select: { company: { select: { name: true } } } }, salesRep: { select: { name: true } }, csr: { select: { name: true } } } }) : null;
  return NextResponse.json({ purchaseOrder: po, job });
}

const money = (v: unknown) => {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const n = parseFloat(String(v).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
};

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await staffSession();
  if (!session) return denied();
  if (!canPo(session.role)) return NextResponse.json({ error: "Only CSRs, accounting, the plant managers and owners change POs." }, { status: 403 });
  const prisma: any = (await import("@/lib/prisma")).default;
  const { id } = await params;
  const po = await prisma.purchaseOrder.findUnique({ where: { id } });
  if (!po) return NextResponse.json({ error: "PO not found" }, { status: 404 });
  if (po.jobId && !(await repCanJob(prisma, session, po.jobId))) return notYours();
  const b = await request.json().catch(() => ({}));
  const done = async (data: any) => {
    const updated = await prisma.purchaseOrder.update({ where: { id }, data });
    await syncLinesToPo(prisma, updated);
    return NextResponse.json({ purchaseOrder: updated });
  };

  if (b.action === "receive") {
    if (po.status === "cancelled") return NextResponse.json({ error: "This PO is cancelled." }, { status: 400 });
    const actual = money(b.actualAmount);
    if (Number.isNaN(actual) || (actual !== null && actual < 0)) return NextResponse.json({ error: "The billed amount should be a dollar amount, e.g. 450.00" }, { status: 400 });
    const when = /^\d{4}-\d{2}-\d{2}$/.test(String(b.receivedDate || "")) ? new Date(`${b.receivedDate}T12:00:00Z`) : new Date();
    return done({ status: "received", receivedDate: when, receivedBy: session.name, actualAmount: actual ?? po.totalAmount ?? null, vendorInvoiceNumber: String(b.vendorInvoiceNumber || "").trim().slice(0, 40) || null });
  }
  if (b.action === "reopen") return done({ status: "ordered", receivedDate: null, receivedBy: null, actualAmount: null, vendorInvoiceNumber: null });
  if (b.status === "cancelled") return done({ status: "cancelled" });
  if (b.status && !b.action) return NextResponse.json({ error: "Use Receive or Cancel." }, { status: 400 });

  if (b.action === "link" || b.action === "unlink") {
    if (po.status === "cancelled") return NextResponse.json({ error: "This PO is cancelled." }, { status: 400 });
    if (b.action === "unlink") {
      await prisma.purchaseFlag.updateMany({ where: { id: String(b.serviceId || ""), purchaseOrderId: id }, data: { purchaseOrderId: null, poNumber: null, status: "needed", orderedDate: null, receivedDate: null } });
      return NextResponse.json({ purchaseOrder: po });
    }
    const jobId = String(b.jobId || po.jobId || "");
    if (!jobId || (po.jobId && po.jobId !== jobId)) return NextResponse.json({ error: `PO ${po.poNumber} belongs to another job.` }, { status: 400 });
    if (!(await repCanJob(prisma, session, jobId))) return notYours();
    const ids: string[] = Array.isArray(b.serviceIds) ? b.serviceIds.map(String) : [];
    const lines = await prisma.purchaseFlag.findMany({ where: { id: { in: ids }, jobId }, select: { id: true } });
    if (!lines.length) return NextResponse.json({ error: "Pick a line on this job." }, { status: 400 });
    // An unassigned PO (e.g. made from the Purchase Orders page) now belongs to this job.
    const updated = po.jobId ? po : await prisma.purchaseOrder.update({ where: { id }, data: { jobId } });
    await prisma.purchaseFlag.updateMany({ where: { id: { in: lines.map((l: any) => l.id) } }, data: { purchaseOrderId: id, vendor: po.vendor, orderedDate: new Date() } });
    await syncLinesToPo(prisma, updated);
    return NextResponse.json({ purchaseOrder: updated });
  }

  const wrong = paperError(b.lines);
  if (wrong) return NextResponse.json({ error: wrong }, { status: 400 });
  const data: any = cleanPo(b);
  if (!data.vendor) return NextResponse.json({ error: "Who is the vendor?" }, { status: 400 });
  if (!data.category) delete data.category;
  if ("vendorCompanyId" in b) data.vendorCompanyId = b.vendorCompanyId ? String(b.vendorCompanyId) : null;
  if (b.poNumber !== undefined) {
    const n = cleanPoNumber(b.poNumber);
    if (!validPoNumber(n)) return NextResponse.json({ error: "The PO # should be the number only, e.g. 58464" }, { status: 400 });
    if (n !== po.poNumber) {
      const taken = await prisma.purchaseOrder.findUnique({ where: { poNumber: n } });
      if (taken) return NextResponse.json({ error: `PO ${n} is already used (${taken.vendor}).` }, { status: 409 });
      data.poNumber = n;
    }
  }
  // Put a general PO on a job by its job # (Purchase Orders page), or take it off.
  if (b.jobNumber !== undefined) {
    const jn = String(b.jobNumber || "").trim();
    if (!jn) {
      if (await prisma.purchaseFlag.count({ where: { purchaseOrderId: id } })) return NextResponse.json({ error: "This PO covers lines on its job. Unlink them on the job first." }, { status: 400 });
      data.jobId = null;
    } else {
      const job = await prisma.job.findFirst({ where: { jobNumber: { equals: jn, mode: "insensitive" } }, select: { id: true } });
      if (!job) return NextResponse.json({ error: `No job ${jn}.` }, { status: 404 });
      if (!(await repCanJob(prisma, session, job.id))) return notYours();
      if (po.jobId && po.jobId !== job.id && (await prisma.purchaseFlag.count({ where: { purchaseOrderId: id } }))) return NextResponse.json({ error: "This PO covers lines on its job. Unlink them on the job first." }, { status: 400 });
      data.jobId = job.id;
    }
  }
  return done(data);
}
