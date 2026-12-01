import { NextRequest, NextResponse } from "next/server";
import { staffSession, denied } from "@/lib/api-guard";
import { isScopedRep, repCanJob, repScope, notYours } from "@/lib/rep-scope";
import { cleanPo, cleanPoNumber, nextPoNumber, validPoNumber } from "@/lib/purchase-orders";

// Outside-vendor purchase orders (Carrie 12/1/26).
// GET ?jobId=        -> that job's POs + the next number
// GET ?q=            -> search by PO #, vendor or job # (the Purchase Orders list)
// GET ?vendors=1     -> vendors used before, with their last contact details
// POST { jobId, poNumber, vendor, ..., lines[] } -> new PO
const withJobs = async (prisma: any, pos: any[]) => {
  const ids = [...new Set(pos.map((p) => p.jobId).filter(Boolean))];
  const jobs = ids.length ? await prisma.job.findMany({ where: { id: { in: ids } }, select: { id: true, jobNumber: true, name: true, order: { select: { company: { select: { name: true } } } } } }) : [];
  const by = new Map(jobs.map((j: any) => [j.id, { jobNumber: j.jobNumber, name: j.name, customer: j.order?.company?.name || "" }]));
  return pos.map((p) => ({ ...p, job: p.jobId ? by.get(p.jobId) || null : null }));
};

export async function GET(request: NextRequest) {
  const session = await staffSession();
  if (!session) return denied();
  const prisma: any = (await import("@/lib/prisma")).default;
  if (!prisma) return NextResponse.json({ purchaseOrders: [] });
  const sp = request.nextUrl.searchParams;
  const jobId = sp.get("jobId");
  if (sp.get("vendors")) {
    const pos = await prisma.purchaseOrder.findMany({ orderBy: { createdAt: "desc" }, take: 500, select: { vendor: true, vendorNumber: true, accountNumber: true, vendorPhone: true, vendorFax: true, vendorCell: true, vendorEmail: true } });
    const seen = new Map<string, any>();
    for (const p of pos) if (p.vendor && !seen.has(p.vendor.toLowerCase())) seen.set(p.vendor.toLowerCase(), p);
    const vp = await prisma.vendorPurchase.findMany({ where: { vendor: { not: null } }, distinct: ["vendor"], select: { vendor: true }, take: 300 }).catch(() => []);
    for (const v of vp) if (v.vendor && !seen.has(v.vendor.toLowerCase())) seen.set(v.vendor.toLowerCase(), { vendor: v.vendor });
    return NextResponse.json({ vendors: [...seen.values()].sort((a, b) => a.vendor.localeCompare(b.vendor)) });
  }
  if (jobId) {
    if (!(await repCanJob(prisma, session, jobId))) return notYours();
    const pos = await prisma.purchaseOrder.findMany({ where: { jobId }, orderBy: { poNumber: "asc" } });
    return NextResponse.json({ purchaseOrders: pos, nextNumber: await nextPoNumber(prisma) });
  }
  const q = (sp.get("q") || "").trim();
  const sc = isScopedRep(session) ? await repScope(prisma, session) : null;
  const where: any = {};
  if (sc) where.jobId = { in: sc.jobIds };
  if (q) {
    const jobs = await prisma.job.findMany({ where: { jobNumber: { contains: q, mode: "insensitive" } }, select: { id: true }, take: 200 });
    where.OR = [{ poNumber: { contains: q } }, { vendor: { contains: q, mode: "insensitive" } }, ...(jobs.length ? [{ jobId: { in: jobs.map((j: any) => j.id) } }] : [])];
  }
  const pos = await prisma.purchaseOrder.findMany({ where, orderBy: { createdAt: "desc" }, take: 200 });
  return NextResponse.json({ purchaseOrders: await withJobs(prisma, pos), nextNumber: await nextPoNumber(prisma) });
}

export async function POST(request: NextRequest) {
  const session = await staffSession();
  if (!session) return denied();
  const prisma: any = (await import("@/lib/prisma")).default;
  if (!prisma) return NextResponse.json({ error: "Database not available" }, { status: 500 });
  const b = await request.json().catch(() => ({}));
  const jobId = String(b.jobId || "");
  if (!(await prisma.job.findUnique({ where: { id: jobId }, select: { id: true } }))) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  if (!(await repCanJob(prisma, session, jobId))) return notYours();
  const data = cleanPo(b);
  if (!data.vendor) return NextResponse.json({ error: "Who is the vendor?" }, { status: 400 });
  const poNumber = cleanPoNumber(b.poNumber) || (await nextPoNumber(prisma));
  if (!validPoNumber(poNumber)) return NextResponse.json({ error: "The PO # should be the number only, e.g. 58464" }, { status: 400 });
  const taken = await prisma.purchaseOrder.findUnique({ where: { poNumber } });
  if (taken) return NextResponse.json({ error: `PO ${poNumber} is already used (${taken.vendor}). Use the number FileMaker gave this PO.` }, { status: 409 });
  const po = await prisma.purchaseOrder.create({ data: { ...data, poNumber, jobId, createdBy: session.name } });
  return NextResponse.json({ purchaseOrder: po });
}
