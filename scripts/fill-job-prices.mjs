// Fill the sell price on loaded 2026 jobs that had none in FileMaker, from Denise's Sage
// purchase history reports (Benjy 12/2/26). Input: JSON [[jobNumber, amount], ...].
// Only touches loaded jobs with no price; a job that already has one is left alone.
//   DATABASE_URL=... node scripts/fill-job-prices.mjs fills.json
import pg from "pg"; import fs from "fs";
// --reset: the list replaces prices this script filled earlier (use only with a list of jobs that had no FileMaker price)
const RESET = process.argv.includes("--reset");
const fills = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect();
console.log(new URL(process.env.DATABASE_URL).host);
let n = 0, sum = 0; const skipped = [];
await c.query("BEGIN");
for (const [job, amt] of fills) {
  const r = await c.query(`update "Job" set "quotedPrice" = $2, "updatedAt" = now() where "jobNumber" = $1 and source = 'filemaker' and ("quotedPrice" is null or $3) returning "orderId"`, [job, amt, RESET]);
  if (r.rowCount) { n++; sum += amt; await c.query(`update "Order" set "totalAmount" = $2 where id = $1 and ("totalAmount" is null or $3)`, [r.rows[0].orderId, amt, RESET]); }
  else skipped.push(job);
}
await c.query("COMMIT");
console.log(`filled ${n} jobs, $${sum.toFixed(2)}; already had a price or not found: ${skipped.length} ${skipped.slice(0, 20).join(", ")}`);
await c.end();
