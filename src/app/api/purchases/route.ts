import { NextRequest, NextResponse } from "next/server";
import { staffSession, denied } from "@/lib/api-guard";
import { repCanJob, notYours } from "@/lib/rep-scope";
import { canPo, lineCategory } from "@/lib/purchase-orders";

// A job's purchase lines (PurchaseFlag): paper, ink, dies, outside services.
// Each line keeps the ESTIMATED cost; the PO that covers it (purchase-orders API)
// holds what was ordered and billed. 12/4/26: estimated cost now saves (the page
// sent estCost, the API read estimatedCost, so it was always blank), staff only,
// lines can be edited and removed.
const money = (v: unknown) => {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  const n = parseFloat(String(v).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};

export async function GET(request: NextRequest) {
  const session = await staffSession();
  if (!session) return denied(); // 11/22/26 lock-down: staff login required
  const prisma: any = (await import("@/lib/prisma")).default;
  if (!prisma) return NextResponse.json({ purchases: [] });
  const jobId = request.nextUrl.searchParams.get("jobId");
  if (jobId && !(await repCanJob(prisma, session, jobId))) return notYours();
  const purchases = await prisma.purchaseFlag.findMany({
    where: jobId ? { jobId } : {},
    include: { job: { select: { id: true, jobNumber: true, name: true } }, purchaseOrder: { select: { id: true, poNumber: true, status: true } } },
    orderBy: { createdAt: "asc" },
    take: jobId ? undefined : 500,
  });
  return NextResponse.json({ purchases });
}

export async function POST(request: NextRequest) {
  const session = await staffSession();
  if (!session) return denied();
  const prisma: any = (await import("@/lib/prisma")).default;
  if (!prisma) return NextResponse.json({ error: "Database not available" }, { status: 500 });
  const b = await request.json().catch(() => ({}));
  const jobId = String(b.jobId || "");
  const description = String(b.description || "").trim().slice(0, 2000);
  if (!jobId || !description) return NextResponse.json({ error: "What's being bought?" }, { status: 400 });
  if (!(await prisma.job.findUnique({ where: { id: jobId }, select: { id: true } }))) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  if (!(await repCanJob(prisma, session, jobId))) return notYours();
  const purchase = await prisma.purchaseFlag.create({
    data: {
      jobId,
      category: lineCategory(b.category),
      description,
      vendor: String(b.vendor || "").trim().slice(0, 120) || null,
      estimatedCost: money(b.estimatedCost ?? b.estCost),
      notes: String(b.notes || "").trim().slice(0, 2000) || null,
      status: "needed",
    },
  });
  return NextResponse.json({ purchase });
}

// PUT { id, description?, vendor?, estimatedCost?, category?, status? }
// Status can only be set by hand on a line no PO covers (e.g. paper from stock);
// a covered line follows its PO.
export async function PUT(request: NextRequest) {
  const session = await staffSession();
  if (!session) return denied();
  const prisma: any = (await import("@/lib/prisma")).default;
  if (!prisma) return NextResponse.json({ ok: true });
  const b = await request.json().catch(() => ({}));
  const line = await prisma.purchaseFlag.findUnique({ where: { id: String(b.id || "") } });
  if (!line) return NextResponse.json({ error: "Line not found" }, { status: 404 });
  if (!(await repCanJob(prisma, session, line.jobId))) return notYours();
  const data: Record<string, unknown> = {};
  if (b.description !== undefined) { const d = String(b.description).trim().slice(0, 2000); if (!d) return NextResponse.json({ error: "What's being bought?" }, { status: 400 }); data.description = d; }
  if (b.vendor !== undefined) data.vendor = String(b.vendor || "").trim().slice(0, 120) || null;
  if (b.estimatedCost !== undefined) data.estimatedCost = money(b.estimatedCost);
  if (b.category !== undefined) data.category = lineCategory(b.category);
  if (b.status !== undefined) {
    if (line.purchaseOrderId) return NextResponse.json({ error: "This line follows its PO. Receive or cancel the PO instead." }, { status: 400 });
    const st = String(b.status).toLowerCase();
    if (!["needed", "ordered", "received"].includes(st)) return NextResponse.json({ error: "Unknown status" }, { status: 400 });
    data.status = st;
    data.orderedDate = st === "needed" ? null : line.orderedDate || new Date();
    data.receivedDate = st === "received" ? new Date() : null;
  }
  const purchase = await prisma.purchaseFlag.update({ where: { id: line.id }, data });
  return NextResponse.json({ ok: true, purchase });
}

// DELETE ?id= : remove a line no PO covers.
export async function DELETE(request: NextRequest) {
  const session = await staffSession();
  if (!session) return denied();
  if (!canPo(session.role)) return NextResponse.json({ error: "Only CSRs, accounting, the plant managers and owners remove purchase lines." }, { status: 403 });
  const prisma: any = (await import("@/lib/prisma")).default;
  const line = await prisma.purchaseFlag.findUnique({ where: { id: request.nextUrl.searchParams.get("id") || "" } });
  if (!line) return NextResponse.json({ error: "Line not found" }, { status: 404 });
  if (line.purchaseOrderId) return NextResponse.json({ error: "A PO covers this line. Unlink or cancel the PO first." }, { status: 400 });
  await prisma.purchaseFlag.delete({ where: { id: line.id } });
  return NextResponse.json({ ok: true });
}
