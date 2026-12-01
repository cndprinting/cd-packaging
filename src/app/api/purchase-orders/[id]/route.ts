import { NextRequest, NextResponse } from "next/server";
import { staffSession, denied } from "@/lib/api-guard";
import { repCanJob, notYours } from "@/lib/rep-scope";
import { cleanPo, cleanPoNumber, validPoNumber } from "@/lib/purchase-orders";

// One PO: GET (with the job header for the printout), PATCH (edit, renumber, cancel).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await staffSession();
  if (!session) return denied();
  const prisma: any = (await import("@/lib/prisma")).default;
  const { id } = await params;
  const po = await prisma.purchaseOrder.findUnique({ where: { id } });
  if (!po) return NextResponse.json({ error: "PO not found" }, { status: 404 });
  if (po.jobId && !(await repCanJob(prisma, session, po.jobId))) return notYours();
  const job = po.jobId ? await prisma.job.findUnique({ where: { id: po.jobId }, select: { id: true, jobNumber: true, name: true, estimateNumber: true, repName: true, salesRep: { select: { name: true } }, csr: { select: { name: true } } } }) : null;
  return NextResponse.json({ purchaseOrder: po, job });
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await staffSession();
  if (!session) return denied();
  const prisma: any = (await import("@/lib/prisma")).default;
  const { id } = await params;
  const po = await prisma.purchaseOrder.findUnique({ where: { id } });
  if (!po) return NextResponse.json({ error: "PO not found" }, { status: 404 });
  if (po.jobId && !(await repCanJob(prisma, session, po.jobId))) return notYours();
  const b = await request.json().catch(() => ({}));
  const data: any = b.status ? { status: ["ordered", "received", "cancelled"].includes(b.status) ? b.status : po.status } : cleanPo(b);
  if (!b.status && !data.vendor) return NextResponse.json({ error: "Who is the vendor?" }, { status: 400 });
  if (b.poNumber !== undefined) {
    const n = cleanPoNumber(b.poNumber);
    if (!validPoNumber(n)) return NextResponse.json({ error: "The PO # should be the number only, e.g. 58464" }, { status: 400 });
    if (n !== po.poNumber) {
      const taken = await prisma.purchaseOrder.findUnique({ where: { poNumber: n } });
      if (taken) return NextResponse.json({ error: `PO ${n} is already used (${taken.vendor}).` }, { status: 409 });
      data.poNumber = n;
    }
  }
  return NextResponse.json({ purchaseOrder: await prisma.purchaseOrder.update({ where: { id }, data }) });
}
