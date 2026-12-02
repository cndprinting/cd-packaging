// FileMaker has a few due dates typed with the wrong year (2024, 2002, 2626...). Found 12/2/26
// when the year went on the Jobs list. Only the clear ones are fixed: the year is not the
// year the job was entered (or the next), and the same month and day in the entered year
// lands from a week before to 200 days after the entered date. Anything else is left as
// FileMaker has it and listed. Dry run unless --apply.
//   DATABASE_URL=... node scripts/fix-fm-due-years.mjs [--apply]
import pg from "pg";
const APPLY = process.argv.includes("--apply");
const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect();
console.log(`${APPLY ? "APPLYING to" : "DRY RUN on"} ${new URL(process.env.DATABASE_URL).host}`);
const rows = (await c.query(`select id, "orderId", "jobNumber", "dueDate", "enteredDate" from "Job" where source = 'filemaker' and "dueDate" is not null and "enteredDate" is not null`)).rows;
const DAY = 86400000; let n = 0;
for (const j of rows) {
  const e = j.enteredDate, y = j.dueDate.getUTCFullYear();
  if (y === e.getUTCFullYear() || y === e.getUTCFullYear() + 1) continue;
  const d = new Date(Date.UTC(e.getUTCFullYear(), j.dueDate.getUTCMonth(), j.dueDate.getUTCDate(), 12));
  const gap = (d - e) / DAY;
  if (gap < -7 || gap > 200) { console.log(`left alone ${j.jobNumber}: entered ${e.toISOString().slice(0, 10)}, due ${j.dueDate.toISOString().slice(0, 10)}`); continue; }
  console.log(`${j.jobNumber}: entered ${e.toISOString().slice(0, 10)}, due ${j.dueDate.toISOString().slice(0, 10)} -> ${d.toISOString().slice(0, 10)}`);
  n++;
  if (APPLY) { await c.query(`update "Job" set "dueDate" = $2 where id = $1`, [j.id, d]); await c.query(`update "Order" set "dueDate" = $2 where id = $1`, [j.orderId, d]); }
}
console.log(`${n} due dates ${APPLY ? "fixed" : "would be fixed"}`);
await c.end();
