// Link tickets that already carry an estimate number to an estimate record (demo 12/4/26).
// FileMaker history jobs and website orders ("Web ...") are left as text.
//   npx tsx scripts/link-job-estimates.ts            (dry run)
//   npx tsx scripts/link-job-estimates.ts --apply
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { linkEstimate } from "../src/lib/estimates";

const APPLY = process.argv.includes("--apply");
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

(async () => {
  const jobs = await prisma.job.findMany({
    where: { estimateNumber: { not: null }, quoteId: null, OR: [{ source: null }, { source: { not: "filemaker" } }] } as any,
    select: { id: true, jobNumber: true, estimateNumber: true },
  });
  for (const j of jobs) {
    const n = String(j.estimateNumber || "").trim();
    if (!n || /^web\b/i.test(n)) { console.log(`skip ${j.jobNumber} (${n || "blank"})`); continue; }
    console.log(`${APPLY ? "link" : "would link"} ${j.jobNumber} -> ${n}`);
    if (APPLY) await linkEstimate(prisma, j.id, n, { by: "Backfill 12/4/26" });
  }
  await prisma.$disconnect(); await pool.end();
})();
