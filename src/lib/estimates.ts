// Estimate <-> job ticket <-> invoice (Denise, company demo 12/4/26).
//
// Estimate numbers and job numbers stay separate. A ticket links to the estimate it came
// from (Job.quoteId), so accounting bills from the right commercial terms without pulling
// the quote by hand. Mary still estimates in E&M, so an E&M estimate number typed on a
// ticket (or read off the estimate PDF in the CSR queue) becomes a Quote record with
// source "em": its number, quantity and price as accepted. Godzilla estimates are linked
// when they convert; a change order links the ticket to the new revision, and the earlier
// revisions stay as they were. Tickets without an estimate (samples, business cards,
// reorders) simply have no link. Invoices copy what they bill, plus the estimate number at
// the time (Invoice.estimateNumber), so revising an estimate never changes an invoice.

const r2 = (n: number) => Math.round(n * 100) / 100;
export const cleanEstimateNumber = (v: unknown) => String(v ?? "").trim().replace(/^#\s*/, "").slice(0, 60);
// Website orders carry "Web <ref>" in the estimate box; they are not estimates.
const notAnEstimate = (n: string) => /^web\b/i.test(n);

/** Link a ticket to its estimate by number: find it, or record the E&M estimate. Blank unlinks. */
export async function linkEstimate(prisma: any, jobId: string, numberRaw: unknown, extra: { quantity?: number | null; price?: number | null; read?: unknown; by?: string | null } = {}) {
  const number = cleanEstimateNumber(numberRaw);
  const job = await prisma.job.findUnique({ where: { id: jobId }, select: { id: true, name: true, quantity: true, quotedPrice: true, quoteId: true, order: { select: { companyId: true, company: { select: { name: true } } } } } });
  if (!job) return null;
  if (!number) {
    await prisma.job.update({ where: { id: jobId }, data: { quoteId: null, estimateNumber: null } });
    return null;
  }
  if (notAnEstimate(number)) {
    await prisma.job.update({ where: { id: jobId }, data: { quoteId: null, estimateNumber: number } });
    return null;
  }
  let q = await prisma.quote.findFirst({ where: { quoteNumber: { equals: number, mode: "insensitive" } }, orderBy: { createdAt: "asc" } });
  if (!q) {
    const quantity = Math.max(0, Math.round(Number(extra.quantity ?? job.quantity) || 0));
    const total = r2(Number(extra.price ?? job.quotedPrice) || 0);
    q = await prisma.quote.create({ data: {
      quoteNumber: number, source: "em", status: "CONVERTED",
      companyId: job.order?.companyId || null, customerName: job.order?.company?.name || "Unknown",
      productName: job.name || "Estimate", quantity, totalPrice: total, unitPrice: quantity ? Math.round((total / quantity) * 100000) / 100000 : 0,
      specs: JSON.stringify({ em: true, read: extra.read ?? null }), createdBy: extra.by || null, convertedJobId: jobId,
    } });
  }
  await prisma.job.update({ where: { id: jobId }, data: { quoteId: q.id, estimateNumber: q.quoteNumber } });
  return q;
}

type Line = { qty: string; description: string; amount: number };

/** Everything accounting needs to bill a ticket: the job, its estimate, changes, and suggested lines. */
export async function jobBilling(prisma: any, jobId: string) {
  const job = await prisma.job.findUnique({
    where: { id: jobId },
    select: { id: true, jobNumber: true, name: true, quantity: true, quotedPrice: true, aaCharges: true, customerPO: true, estimateNumber: true, quoteId: true, invoiceInstructions: true,
      lineItems: { select: { description: true, quantity: true }, orderBy: { sortOrder: "asc" } } } as any,
  }) as any;
  if (!job) return null;
  let estimate: any = null;
  if (job.quoteId) {
    const q = await prisma.quote.findUnique({ where: { id: job.quoteId } });
    if (q) {
      const rootId = q.parentQuoteId || q.id;
      const family = await prisma.quote.findMany({ where: { OR: [{ id: rootId }, { parentQuoteId: rootId }] }, orderBy: { revision: "asc" }, select: { id: true, quoteNumber: true, revision: true, totalPrice: true, quantity: true, createdAt: true, changeOrderNote: true } });
      let specs: any = {};
      try { specs = q.specs ? JSON.parse(q.specs) : {}; } catch { /* plain text */ }
      // Lines Mary's estimate showed: E&M PDFs read in the CSR queue, or a Godzilla estimate's quantity tiers / wholesale SKUs.
      const read = specs?.read || null;
      const tiers = Array.isArray(read?.quantities) ? read.quantities.map((t: any) => ({ quantity: t.quantity, price: t.price ?? null })) : [];
      let skus: any[] = [];
      try { skus = q.sourcingItems ? JSON.parse(q.sourcingItems) : []; } catch { /* none */ }
      const files = await prisma.attachment.findMany({ where: { OR: [{ quoteId: q.id }, { jobId, kind: "quote" }] }, select: { id: true, name: true, url: true, kind: true }, orderBy: { createdAt: "asc" } }).catch(() => []);
      estimate = {
        id: q.id, number: q.quoteNumber, source: q.source || "godzilla", revision: q.revision || 1, status: q.status,
        customerName: q.customerName, productName: q.productName, description: q.description || null,
        quantity: q.quantity, unitPrice: q.unitPrice, totalPrice: q.totalPrice, date: q.createdAt,
        notes: q.customerNotes || read?.notes || null, specs: read?.specs || null, tiers,
        skus: Array.isArray(skus) ? skus.map((s: any) => ({ sku: s.sku, quantity: s.quantity })) : [],
        original: family[0] && family[0].id !== q.id ? { number: family[0].quoteNumber, totalPrice: family[0].totalPrice, quantity: family[0].quantity } : null,
        changes: family.filter((f: any) => (f.revision || 1) > 1).map((f: any) => ({ number: f.quoteNumber, revision: f.revision, totalPrice: f.totalPrice, quantity: f.quantity, date: f.createdAt, note: f.changeOrderNote || null })),
        files,
      };
    }
  }
  const agreed = r2(Number(job.quotedPrice) || 0);
  const aa = r2(Number(job.aaCharges) || 0);
  // Suggested invoice lines: the job at its agreed price (change orders update it), plus AAs.
  const lines: Line[] = [];
  if (agreed > 0) lines.push({ qty: job.quantity ? String(job.quantity) : "", description: `Job ${job.jobNumber}${job.estimateNumber ? ` · Est. ${job.estimateNumber}` : ""} · ${job.name}`, amount: agreed });
  if (aa > 0) lines.push({ qty: "", description: "Author's alterations", amount: aa });
  const billTotal = r2(agreed + aa);
  const baseEstimate = estimate ? Number(estimate.original?.totalPrice ?? estimate.totalPrice) || 0 : 0;
  return {
    job: { id: job.id, jobNumber: job.jobNumber, name: job.name, quantity: job.quantity, customerPO: job.customerPO, estimateNumber: job.estimateNumber, agreedPrice: agreed, aaCharges: aa, invoiceInstructions: stripRich(job.invoiceInstructions) || null,
      versions: (job.lineItems || []).filter((l: any) => l.quantity).map((l: any) => ({ description: l.description, quantity: l.quantity })) },
    estimate,
    lines,
    billTotal,
    // Billed vs the original estimate: change orders and AAs show up here.
    variance: estimate && baseEstimate ? r2(billTotal - baseEstimate) : null,
  };
}import { stripRich } from "@/lib/rich-text";

