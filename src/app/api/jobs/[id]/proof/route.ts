import { NextRequest, NextResponse } from "next/server";
import { staffSession, denied } from "@/lib/api-guard";
import { repCanJob, notYours } from "@/lib/rep-scope";

// Pre-press on the CSR's ticket (demo feedback 12/4/26). Mike still does the physical
// pre-press; the CSR coordinates with him and the customer directly, then ticks
// "Proof approved" here. That tick is the proof half of the press gate, and it unlocks
// Send to Komori / Send to Digital (which tells Darrin and Mike the job is coming).
// POST { approved: true | false }
const PROOF_TICK_ROLES = ["CSR", "OWNER", "GM", "ADMIN"];
const BEFORE_APPROVAL = ["QUOTE", "ARTWORK_RECEIVED", "STRUCTURAL_DESIGN", "PROOFING", "PREPRESS"];

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await staffSession();
  if (!session) return denied();
  if (!PROOF_TICK_ROLES.includes(session.role)) return NextResponse.json({ error: "The CSR marks the proof approved." }, { status: 403 });
  const prisma: any = (await import("@/lib/prisma")).default;
  const { id } = await params;
  const job = await prisma.job.findUnique({ where: { id }, select: { id: true, jobNumber: true, orderId: true, status: true, proofApprovedAt: true, routeStatus: true } });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  if (!(await repCanJob(prisma, session, id))) return notYours();
  const b = await request.json().catch(() => ({}));
  const approved = !!b.approved;
  if (!approved && job.routeStatus && job.routeStatus !== "PRE" && !(job.routeStatus === "DIG" && job.status === "CUSTOMER_APPROVAL")) return NextResponse.json({ error: "This job has gone to production. Ask Darrin before un-approving the proof." }, { status: 400 });
  const data: any = approved
    ? { proofApprovedAt: job.proofApprovedAt || new Date(), proofApprovedBy: session.name }
    : { proofApprovedAt: null, proofApprovedBy: null };
  if (approved && BEFORE_APPROVAL.includes(job.status)) data.status = "CUSTOMER_APPROVAL";
  if (!approved && job.status === "CUSTOMER_APPROVAL") data.status = "PROOFING";
  const upd = await prisma.job.update({ where: { id }, data, select: { proofApprovedAt: true, proofApprovedBy: true, status: true } });
  await prisma.activityLog.create({ data: { orderId: job.orderId, userId: session.id, action: approved ? "PROOF_APPROVED" : "PROOF_UNAPPROVED", details: `${job.jobNumber}: proof ${approved ? "approved" : "un-approved"} by ${session.name}` } }).catch(() => {});
  return NextResponse.json({ ok: true, ...upd });
}

// GET -> { proofApprovedAt, proofApprovedBy, canTick }
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await staffSession();
  if (!session) return denied();
  const prisma: any = (await import("@/lib/prisma")).default;
  const { id } = await params;
  if (!(await repCanJob(prisma, session, id))) return notYours();
  const job = await prisma.job.findUnique({ where: { id }, select: { proofApprovedAt: true, proofApprovedBy: true } });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  return NextResponse.json({ ...job, canTick: PROOF_TICK_ROLES.includes(session.role) });
}
