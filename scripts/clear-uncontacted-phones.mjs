// Simon + Benjy 12/7/26: prospects nobody has contacted yet lose their phone numbers;
// reps enrich the right number when they work the lead. Only pipelineStage LEAD +
// stage "New Lead (Not contacted)" + no notes written by a person. Qualified and
// customers are never touched. Writes a CSV backup of every number removed first.
//   node --env-file=.env scripts/clear-uncontacted-phones.mjs "<backup.csv>" [--apply]
import pg from "pg";
import fs from "fs";

const [out, flag] = process.argv.slice(2);
const APPLY = flag === "--apply";
if (!out) { console.log("usage: <backup.csv> [--apply]"); process.exit(1); }
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
const scope = `l."pipelineStage" = 'LEAD' AND l.stage = 'New Lead (Not contacted)'
  AND NOT EXISTS (SELECT 1 FROM "LeadNote" n WHERE n."leadId" = l.id AND n.kind = 'human')`;
const leads = (await c.query(`SELECT l.id, l."companyName", l."ownerName", l."contactName", l."contactPhone", l.numbers FROM "Lead" l WHERE ${scope}
  AND (coalesce(l."contactPhone",'') <> '' OR coalesce(l.numbers,'') <> '')`)).rows;
const contacts = (await c.query(`SELECT lc.id, l."companyName", l."ownerName", lc.name, lc.phone, lc."phoneCandidates" FROM "LeadContact" lc JOIN "Lead" l ON l.id = lc."leadId"
  WHERE ${scope} AND lc."phoneConfirmedAt" IS NULL AND (coalesce(lc.phone,'') <> '' OR coalesce(lc."phoneCandidates",'') <> '')`)).rows;

const q = (v) => `"${String(v ?? "").replace(/"/g, '""').replace(/\r?\n/g, " | ")}"`;
const rows = [["Company", "Owner", "Where", "Contact", "Phone", "Other numbers"].map(q).join(",")];
for (const l of leads) rows.push([l.companyName, l.ownerName, "Lead", l.contactName, l.contactPhone, l.numbers].map(q).join(","));
for (const x of contacts) rows.push([x.companyName, x.ownerName, "Contact", x.name, x.phone, x.phoneCandidates].map(q).join(","));
fs.writeFileSync(out, "﻿" + rows.join("\r\n"));
const companies = new Set([...leads.map((l) => l.companyName), ...contacts.map((x) => x.companyName)]);
console.log(`backup: ${rows.length - 1} rows, ${companies.size} leads -> ${out}`);

if (APPLY) {
  await c.query("BEGIN");
  const a = await c.query(`UPDATE "Lead" l SET "contactPhone" = NULL, numbers = NULL WHERE ${scope} AND (coalesce(l."contactPhone",'') <> '' OR coalesce(l.numbers,'') <> '')`);
  const b = await c.query(`UPDATE "LeadContact" lc SET phone = NULL, "phoneCandidates" = NULL FROM "Lead" l WHERE l.id = lc."leadId" AND ${scope} AND lc."phoneConfirmedAt" IS NULL
    AND (coalesce(lc.phone,'') <> '' OR coalesce(lc."phoneCandidates",'') <> '')`);
  await c.query("COMMIT");
  console.log(`cleared: ${a.rowCount} lead rows, ${b.rowCount} contact rows`);
} else console.log("dry run; add --apply");
await c.end();
