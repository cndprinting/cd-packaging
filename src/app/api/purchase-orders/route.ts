import { NextRequest, NextResponse } from "next/server";
import { staffSession, denied } from "@/lib/api-guard";
import { isScopedRep, repCanJob, repScope, notYours } from "@/lib/rep-scope";
import { canPo, cleanCategory, cleanPo, cleanPoNumber, jobPurchaseCosts, nextPoNumber, syncLinesToPo, validPoNumber } from "@/lib/purchase-orders";
import { paperError } from "@/lib/paper-po";

// Purchase orders: C&D's one purchasing system (Carrie 12/1/26; demo feedback 12/4/26).
// A PO can belong to a job (outside services, job paper, dies) or to nothing
// (supplies, materials, other company purchases).
// GET ?jobId=        -> that job's POs, its purchase lines, its costs + the next number
// GET ?linkable=JOB  -> open POs that could cover a line on that job (its own + unassigned)
// GET ?costs=1       -> estimated / committed / actual purchase costs per job (job costing)
// GET ?q=&status=&scope=job|general -> the Purchase Orders list
// GET ?vendors=1     -> vendors: the Vendors list + vendors used on past POs
// POST { jobId?, serviceIds?, poNumber, vendor, ..., lines[] } -> new PO
const withJobs = async (prisma: any, pos: any[]) => {
  const ids = [...new Set(pos.map((p) => p.jobId).filter(Boolean))];
  const jobs = ids.length ? await prisma.job.findMany({ where: { id: { in: ids } }, select: { id: true, jobNumber: true, name: true, order: { select: { company: { select: { name: true } } } } } }) : [];
  const by = new Map(jobs.map((j: any) => [j.id, { jobNumber: j.jobNumber, name: j.name, customer: j.order?.company?.name || "" }]));
  return pos.map((p) => ({ ...p, job: p.jobId ? by.get(p.jobId) || null : null }));
};
const SERVICES = { services: { select: { id: true, category: true, description: true, estimatedCost: true } } };

export async function GET(request: NextRequest) {
  const session = await staffSession();
  if (!session) return denied();
  const prisma: any = (await import("@/lib/prisma")).default;
  if (!prisma) return NextResponse.json({ purchaseOrders: [] });
  const sp = request.nextUrl.searchParams;
  const jobId = sp.get("jobId");
  if (sp.get("vendors")) {
    const seen = new Map<string, any>();
    // The Vendors list first, so a pick links the PO to the vendor's record.
    const companies = await prisma.company.findMany({ where: { type: "vendor", isActive: true }, select: { id: true, name: true, phone: true }, orderBy: { name: "asc" }, take: 2000 }).catch(() => []);
    const pos = await prisma.purchaseOrder.findMany({ orderBy: { createdAt: "desc" }, take: 500, select: { vendor: true, vendorCompanyId: true, vendorNumber: true, accountNumber: true, vendorPhone: true, vendorFax: true, vendorCell: true, vendorEmail: true } });
    for (const p of pos) if (p.vendor && !seen.has(p.vendor.toLowerCase())) seen.set(p.vendor.toLowerCase(), p);
    for (const c of companies) {
      const k = c.name.toLowerCase();
      const had = seen.get(k);
      seen.set(k, { ...(had || { vendor: c.name, vendorPhone: c.phone || "" }), vendorCompanyId: c.id });
    }
    const vp = await prisma.vendorPurchase.findMany({ where: { vendor: { not: null } }, distinct: ["vendor"], select: { vendor: true }, take: 300 }).catch(() => []);
    for (const v of vp) if (v.vendor && !seen.has(v.vendor.toLowerCase())) seen.set(v.vendor.toLowerCase(), { vendor: v.vendor });
    return NextResponse.json({ vendors: [...seen.values()].sort((a, b) => a.vendor.localeCompare(b.vendor)) });
  }
  if (jobId) {
    if (!(await repCanJob(prisma, session, jobId))) return notYours();
    const pos = await prisma.purchaseOrder.findMany({ where: { jobId }, orderBy: { poNumber: "asc" }, include: SERVICES });
    const lines = await prisma.purchaseFlag.findMany({ where: { jobId }, orderBy: { createdAt: "asc" } });
    return NextResponse.json({ purchaseOrders: pos, lines, costs: jobPurchaseCosts(lines, pos), nextNumber: await nextPoNumber(prisma), canEdit: canPo(session.role) });
  }
  const linkable = sp.get("linkable");
  if (linkable) {
    if (!(await repCanJob(prisma, session, linkable))) return notYours();
    const pos = await prisma.purchaseOrder.findMany({ where: { status: { not: "cancelled" }, OR: [{ jobId: linkable }, { jobId: null }] }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, poNumber: true, vendor: true, totalAmount: true, jobId: true, status: true } });
    return NextResponse.json({ purchaseOrders: pos });
  }
  const sc = isScopedRep(session) ? await repScope(prisma, session) : null;
  if (sp.get("costs")) {
    const where: any = { jobId: { not: null } };
    if (sc) where.jobId = { in: sc.jobIds };
    const [pos, lines] = await Promise.all([
      prisma.purchaseOrder.findMany({ where, select: { id: true, jobId: true, status: true, totalAmount: true, actualAmount: true } }),
      prisma.purchaseFlag.findMany({ where: sc ? { jobId: { in: sc.jobIds } } : {}, select: { jobId: true, estimatedCost: true, purchaseOrderId: true } }),
    ]);
    const ids = new Set<string>([...pos.map((p: any) => p.jobId), ...lines.filter((l: any) => l.estimatedCost).map((l: any) => l.jobId)]);
    const costs: Record<string, any> = {};
    for (const id of ids) costs[id] = jobPurchaseCosts(lines.filter((l: any) => l.jobId === id), pos.filter((p: any) => p.jobId === id));
    return NextResponse.json({ costs });
  }
  const q = (sp.get("q") || "").trim();
  const and: any[] = [];
  if (sc) and.push({ jobId: { in: sc.jobIds } });
  const status = sp.get("status");
  if (status === "open") and.push({ status: { in: ["ordered", "partial"] } });
  else if (status && ["ordered", "received", "cancelled"].includes(status)) and.push({ status });
  const scope = sp.get("scope");
  if (scope === "job") and.push({ jobId: { not: null } });
  if (scope === "general") and.push({ jobId: null });
  if (q) {
    const jobs = await prisma.job.findMany({ where: { jobNumber: { contains: q, mode: "insensitive" } }, select: { id: true }, take: 200 });
    and.push({ OR: [{ poNumber: { contains: q } }, { vendor: { contains: q, mode: "insensitive" } }, ...(jobs.length ? [{ jobId: { in: jobs.map((j: any) => j.id) } }] : [])] });
  }
  const pos = await prisma.purchaseOrder.findMany({ where: and.length ? { AND: and } : {}, orderBy: { createdAt: "desc" }, take: 300, include: SERVICES });
  return NextResponse.json({ purchaseOrders: await withJobs(prisma, pos), nextNumber: await nextPoNumber(prisma), canEdit: canPo(session.role) });
}

export async function POST(request: NextRequest) {
  const session = await staffSession();
  if (!session) return denied();
  if (!canPo(session.role)) return NextResponse.json({ error: "Only CSRs, accounting, the plant managers and owners make POs." }, { status: 403 });
  const prisma: any = (await import("@/lib/prisma")).default;
  if (!prisma) return NextResponse.json({ error: "Database not available" }, { status: 500 });
  const b = await request.json().catch(() => ({}));
  const jobId = b.jobId ? String(b.jobId) : null;
  if (jobId) {
    if (!(await prisma.job.findUnique({ where: { id: jobId }, select: { id: true } }))) return NextResponse.json({ error: "Job not found" }, { status: 404 });
    if (!(await repCanJob(prisma, session, jobId))) return notYours();
  }
  const wrong = paperError(b.lines);
  if (wrong) return NextResponse.json({ error: wrong }, { status: 400 });
  const data = cleanPo(b);
  if (!data.vendor) return NextResponse.json({ error: "Who is the vendor?" }, { status: 400 });
  const poNumber = cleanPoNumber(b.poNumber) || (await nextPoNumber(prisma));
  if (!validPoNumber(poNumber)) return NextResponse.json({ error: "The PO # should be the number only, e.g. 58464" }, { status: 400 });
  const taken = await prisma.purchaseOrder.findUnique({ where: { poNumber } });
  if (taken) return NextResponse.json({ error: `PO ${poNumber} is already used (${taken.vendor}). Use the number FileMaker gave this PO.` }, { status: 409 });
  // The purchase lines on this job the PO covers (from "Create PO" on a line).
  const serviceIds: string[] = Array.isArray(b.serviceIds) && jobId ? b.serviceIds.map(String) : [];
  const lines = serviceIds.length ? await prisma.purchaseFlag.findMany({ where: { id: { in: serviceIds }, jobId }, select: { id: true, category: true } }) : [];
  const category = cleanCategory(b.category) || (lines.length ? (lines.every((l: any) => /outside/i.test(l.category)) ? "outside_service" : null) : null) || (jobId ? "outside_service" : "supplies");
  const po = await prisma.$transaction(async (tx: any) => {
    const created = await tx.purchaseOrder.create({ data: { ...data, poNumber, jobId, category, vendorCompanyId: b.vendorCompanyId ? String(b.vendorCompanyId) : null, createdBy: session.name } });
    if (lines.length) {
      await tx.purchaseFlag.updateMany({ where: { id: { in: lines.map((l: any) => l.id) } }, data: { purchaseOrderId: created.id, vendor: created.vendor, orderedDate: new Date() } });
      await syncLinesToPo(tx, created);
    }
    return created;
  });
  return NextResponse.json({ purchaseOrder: po });
}
