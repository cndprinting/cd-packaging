// Link shipments that were typed with a job number before that job was in Godzilla.
// Run after scripts/import-filemaker-jobs.mjs (Dec 30 import). Shows the list; --apply links them.
//   node --env-file=.env node_modules/tsx/dist/cli.mjs scripts/link-shipments.mts [--apply]
import * as P from "../src/lib/prisma";
import * as S from "../src/lib/ship-job";
/* eslint-disable @typescript-eslint/no-explicit-any */
const prisma = (P as any).prisma ?? ((P as any).default?.job ? (P as any).default : (P as any).default?.default);
const link = (S as any).linkShipmentsToJob ?? (S as any).default?.linkShipmentsToJob;
const loose = await prisma.shipment.findMany({ where: { jobId: null, kind: "job", jobNumber: { not: null } }, select: { shipmentNumber: true, jobNumber: true, companyId: true, customerName: true, status: true } });
for (const s of loose) {
  const job = await prisma.job.findFirst({ where: { jobNumber: { equals: s.jobNumber.trim(), mode: "insensitive" } }, select: { id: true, status: true, order: { select: { companyId: true, company: { select: { name: true } } } } } });
  const why = !job ? "job not in Godzilla" : s.companyId && s.companyId !== job.order?.companyId ? `DIFFERENT CUSTOMER on the job (${job.order?.company?.name}), left alone` : "match";
  console.log(`${s.shipmentNumber} ${s.jobNumber} ${s.customerName} ${s.status}: ${why}`);
  if (why === "match" && process.argv.includes("--apply")) console.log("  linked", (await link(prisma, job.id)).join(", "));
}
process.exit(0);
