// One customer list (Benjy 12/2/26): every active C&D customer gets its card on the
// funnel's "Existing customers" tab, linked to the customer record (Lead.companyId).
//
// Account owner, per Benjy:
//   1. Ordered in 2026  -> the rep on those FileMaker jobs (Benjy's jobs = House).
//   2. Otherwise        -> the rep on C&D's customer list, if that rep is still here.
//   3. Everyone else (Bill Serata, Deborah Lowrey, Missy Kester, ...) -> House.
// Sub-status: "Active" (ordered in 2026, from the FileMaker export) / "Inactive".
// New cards are agentHold = true: the agents never email an account we already have.
// Existing customer cards keep their owner; a blank sub-status is filled in.
//
// Usage (DATABASE_URL must be set explicitly; dry run unless --apply):
//   node scripts/customers-into-funnel.mjs "<FileMaker jobs file>" "<Customer List.csv>" [--apply]
import fs from "fs";
import crypto from "crypto";
import pg from "pg";

const [fmPath, csvPath] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const APPLY = process.argv.includes("--apply");
const REPORT = (process.argv.find((a) => a.startsWith("--report=")) || "").slice(9); // JSON of every 2026 customer, for Denise/Suzanne to confirm
if (!fmPath || !csvPath || !process.env.DATABASE_URL) { console.error("usage: DATABASE_URL=... node scripts/customers-into-funnel.mjs <fm file> <customer csv> [--apply]"); process.exit(1); }

const SUFFIXES = /\b(incorporated|inc|llc|l l c|ltd|limited|corp|corporation|co|company|pllc|pa|plc|lp|llp|the)\b/g;
const norm = (n) => String(n || "").toLowerCase().replace(/&/g, " and ").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").replace(SUFFIXES, " ").replace(/\s+/g, "");
// FileMaker name -> customer record name, checked by hand 12/2/26 (same company, different spelling).
const ALIASES = {
  "Bloomin Brands": "Bloomin  Branda", "ALIGHT": "ALIGHT SOLUTIONS", "Morton Plant Mease Health Care Foundation": "Morton Plant Mease Foundation",
  "DERMAZONE LLC": "Dermazone Solutions, Inc", "DERMAZONE SOLUTIONS, LLC": "Dermazone Solutions, Inc", "DERMAZONE, LLC": "Dermazone Solutions, Inc", "DERMAZONE , LLC": "Dermazone Solutions, Inc", "DERMAZONE SOLUTIONS LLC": "Dermazone Solutions, Inc",
  "Tempaper  / COLOR CERT": "Tempaper", "SHINEON": "THATS NO MOON DBA SHINE ON", "Don Cesar": "Don Cesar Beach Resort",
  "Raymond James Investment Mgmt": "RAYMOND JAMES INVESTMENT MANAGEMENT", "CORONA BRUSHES": "Corona Brush", "Achieva": "ACHIEVA CREDIT UNION",
  "ROYAL ARUBA ALOE": "Aruba Aloe", "OPTIONS MEDICAL": "OPTIONS MEDICAL WEIGHT LOSS", "DDP Medical": "DDP Medical Supply", "BAYCARE / ST ANTHONY'S": "BAYCARE",
};
const INTERNAL = /^(c\s*&\s*d\b|godzilla$|wikoff test)/i; // C&D's own jobs and tests
// Customers with 2026 jobs that aren't on the Customers list get added (Benjy 12/2/26): House unless he said otherwise.
const NEW_OWNER_NAMES = { "DAILY DOSE": "Suzanne" };
// FileMaker names that are a customer Denise archived (so: flag it, don't re-add).
const ARCHIVED_ALIASES = { "BGS Integrated Graphic Solutions, LLC": "Integrated Graphic Solutions", "BGS Integrated Graphics Solutions": "Integrated Graphic Solutions", "BURNT SUGAR COMEDY": "BURT SUGAR COMEDY" };
// Benjy 12/2/26: reps who left (Lee, Grace, Calum, James Rogers, Bill Serata...) and Jessica = House. Simon = Shimmie.
const CURRENT = { suzanne: "Suzanne", barry: "Barry", bruce: "Bruce", albert: "Albert", simon: "Shimmie" };
const repOf = (raw) => { const f = String(raw || "").trim().split(/\s+/)[0].toLowerCase(); return CURRENT[f] || null; };

// FileMaker 2026 jobs: customer (col 1), order date (col 246), rep (col 418).
const decoder = new TextDecoder("windows-1252");
const fmRows = decoder.decode(fs.readFileSync(fmPath)).split(/\r?\n/).map((l) => l.split("\t")).filter((r) => (r[1] || "").trim());
const fm = new Map(); // norm name -> { name, jobs, reps: Map, last }
const aliasNorm = new Map(Object.entries(ALIASES).map(([a, b]) => [norm(a), norm(b)]));
for (const r of fmRows) {
  if (INTERNAL.test(r[1].trim())) continue;
  const k = aliasNorm.get(norm(r[1])) || norm(r[1]); if (!k) continue;
  const e = fm.get(k) || { name: r[1].trim(), jobs: 0, reps: new Map(), last: null, fmReps: new Set(), addr: null };
  if (String(r[418] || "").trim()) e.fmReps.add(String(r[418]).trim().replace(/\s+/g, " "));
  e.jobs++;
  const rep = String(r[418] || "").trim();
  const who = /^benjy/i.test(rep) || !rep ? "House" : repOf(rep);
  if (who) e.reps.set(who, (e.reps.get(who) || 0) + 1);
  const m = String(r[246] || "").match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) { const d = new Date(+m[3], +m[1] - 1, +m[2]); if (!e.last || d > e.last) { e.last = d; e.addr = { address: (r[2] || "").trim() || null, city: (r[21] || "").trim() || null, state: (r[441] || "").trim().slice(0, 20) || null, contact: (r[4] || "").trim() || null }; } }
  fm.set(k, e);
}
// C&D customer list: Company (col 1), Sales (col 15).
const parseLine = (line) => { const out = []; let cur = "", q = false; for (let i = 0; i < line.length; i++) { const ch = line[i]; if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; } else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out; };
const csvRep = new Map();
for (const line of fs.readFileSync(csvPath, "utf-8").split(/\r?\n/).slice(1)) { const r = parseLine(line); if (r[1]) csvRep.set(norm(r[1]), r[15] || ""); }

const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
const host = new URL(process.env.DATABASE_URL).host;
console.log(`${APPLY ? "APPLYING to" : "DRY RUN on"} ${host}`);
const cos = (await c.query(`select id, name, city, state from "Company" where type = 'customer' and "isActive" and not "isTest"`)).rows;
const NEW_OWNER = Object.fromEntries(Object.entries(NEW_OWNER_NAMES).map(([a, b]) => [norm(a), b]));
const archived = new Map((await c.query(`select name, "archivedReason" from "Company" where type = 'customer' and not "isActive"`)).rows.map((x) => [norm(x.name), x]));
for (const [a, b] of Object.entries(ARCHIVED_ALIASES)) if (archived.has(norm(b))) archived.set(norm(a), archived.get(norm(b)));
const slugs = new Set((await c.query(`select slug from "Company"`)).rows.map((x) => x.slug));
const leads = (await c.query(`select id, "companyName", "companyId", "pipelineStage", "ownerName", stage from "Lead"`)).rows;
const contacts = (await c.query(`select "companyId", name, email, phone, "isPrimary" from "Contact" order by "isPrimary" desc, "createdAt" asc`)).rows;
const firstContact = new Map(); for (const k of contacts) if (!firstContact.has(k.companyId)) firstContact.set(k.companyId, k);
const byCompany = new Map(); for (const l of leads) if (l.companyId) byCompany.set(l.companyId, l);
const byName = new Map(); for (const l of leads) if (!l.companyId) byName.set(norm(l.companyName), l);

const stats = { created: 0, linked: 0, stageFilled: 0, kept: 0, owner: {}, ordered: 0, notOrdered: 0 };
const linkedOpen = [], fmMatched = new Set();
const plan = [];
for (const co of cos) {
  const k = norm(co.name);
  const act = fm.get(k);
  if (act) fmMatched.add(k);
  const topRep = act && [...act.reps.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const owner = topRep || repOf(csvRep.get(k)) || "House";
  const stage = act ? "Active" : "Inactive"; // Active = ordered in 2026 (FileMaker export)
  act ? stats.ordered++ : stats.notOrdered++;
  const existing = byCompany.get(co.id) || byName.get(k);
  if (existing) {
    if (!existing.companyId) { stats.linked++; if (existing.pipelineStage !== "CUSTOMER") linkedOpen.push(`${existing.companyName} (${existing.pipelineStage}, ${existing.ownerName || "-"})`); }
    const fillStage = existing.pipelineStage === "CUSTOMER" && !existing.stage;
    if (fillStage) stats.stageFilled++; else stats.kept++;
    plan.push({ kind: "existing", id: existing.id, companyId: co.id, link: !existing.companyId, stage: fillStage ? stage : null });
    continue;
  }
  stats.created++; stats.owner[owner] = (stats.owner[owner] || 0) + 1;
  const ct = firstContact.get(co.id);
  plan.push({ kind: "new", co, owner, stage, last: act?.last || null, contact: ct });
}
const fmMissing = [...fm.entries()].filter(([k]) => !fmMatched.has(k)).sort((a, b) => b[1].jobs - a[1].jobs);
const fmArchived = fmMissing.filter(([k]) => archived.has(k));
const toAdd = fmMissing.filter(([k]) => !archived.has(k)).map(([k, e]) => ({ k, e, owner: NEW_OWNER[k] || "House" }));
// Every customer with 2026 jobs, with the owner it gets here, for the review list.
if (REPORT) {
  const ownerOf = new Map(plan.filter((p) => p.kind === "new").map((p) => [norm(p.co.name), p.owner]));
  const existingOwner = new Map(leads.filter((l) => l.companyId).map((l) => [l.companyId, l.ownerName]));
  const coByNorm = new Map(cos.map((x) => [norm(x.name), x]));
  const rows = [...fm.entries()].map(([k, e]) => {
    const co = coByNorm.get(k);
    const status = co ? "On Customers list" : archived.has(k) ? `Archived by Denise (${archived.get(k).archivedReason || ""})` : "Added now (was missing)";
    const owner = co ? (ownerOf.get(k) || existingOwner.get(co.id) || byName.get(k)?.ownerName || "") : archived.has(k) ? "" : (NEW_OWNER[k] || "House");
    return { customer: co?.name || e.name, filemakerName: e.name, jobs: e.jobs, lastOrder: e.last ? e.last.toISOString().slice(0, 10) : "", filemakerRep: [...e.fmReps].join(", "), owner, status };
  }).sort((a, b) => b.jobs - a.jobs);
  fs.writeFileSync(REPORT, JSON.stringify(rows, null, 1));
  console.log(`Report: ${rows.length} customers with 2026 jobs -> ${REPORT}`);
}

console.log(`Active customers: ${cos.length} (ordered in 2026: ${stats.ordered}, no 2026 orders: ${stats.notOrdered})`);
console.log(`New funnel cards: ${stats.created}  by owner: ${JSON.stringify(stats.owner)}`);
console.log(`Existing cards linked to their customer: ${stats.linked}; sub-status filled on ${stats.stageFilled}; left as is ${stats.kept}`);
if (linkedOpen.length) console.log(`Customers that are also an open lead (left in their stage):\n  ${linkedOpen.join("\n  ")}`);
console.log(`FileMaker 2026 customers NOT on the Customers list: ${fmMissing.length} (${fmMissing.reduce((s, [, e]) => s + e.jobs, 0)} jobs)`);
console.log(`  archived by Denise (flag, not re-added): ${fmArchived.length} -> ${fmArchived.map(([, e]) => `${e.name} (${e.jobs})`).join(", ")}`);
console.log(`  to add as customers: ${toAdd.length} (${toAdd.reduce((s, x) => s + x.e.jobs, 0)} jobs), owners ${JSON.stringify(toAdd.reduce((m, x) => ((m[x.owner] = (m[x.owner] || 0) + 1), m), {}))}`);

if (APPLY) {
  await c.query("BEGIN");
  try {
    for (const p of plan) {
      if (p.kind === "existing") {
        if (p.link || p.stage) await c.query(`update "Lead" set "companyId" = coalesce("companyId", $2), stage = coalesce(stage, $3), "updatedAt" = now() where id = $1`, [p.id, p.companyId, p.stage]);
        continue;
      }
      const id = "c" + crypto.randomBytes(12).toString("hex");
      await c.query(
        `insert into "Lead" (id, "companyName", "companyId", city, state, "contactName", "contactEmail", "contactPhone", "pipelineStage", stage, "ownerName", source, "agentHold", commentary, "createdAt", "updatedAt")
         values ($1,$2,$3,$4,$5,$6,$7,$8,'CUSTOMER',$9,$10,'customer_list',true,$11,now(),now())`,
        [id, p.co.name, p.co.id, p.co.city, p.co.state, p.contact?.name || null, p.contact?.email || null, p.contact?.phone || null, p.stage, p.owner,
         "[Godzilla 12/2/26] Added from C&D's customer list so every customer is in the funnel. Owner from the 2026 jobs, else the customer list's rep if still here, else House."]);
    }
    for (const { e, owner } of toAdd) {
      const cid = "c" + crypto.randomBytes(12).toString("hex");
      let slug = e.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "customer";
      while (slugs.has(slug)) slug = `${slug}-${crypto.randomBytes(2).toString("hex")}`;
      slugs.add(slug);
      const a = e.addr || {};
      await c.query(`insert into "Company" (id, name, slug, type, address, city, state, "isActive", "isTest", "createdAt", "updatedAt") values ($1,$2,$3,'customer',$4,$5,$6,true,false,now(),now())`, [cid, e.name, slug, a.address || null, a.city || null, a.state || null]);
      if (a.contact) await c.query(`insert into "Contact" (id, "companyId", name, "isPrimary", "createdAt") values ($1,$2,$3,true,now())`, ["c" + crypto.randomBytes(12).toString("hex"), cid, a.contact]);
      await c.query(
        `insert into "Lead" (id, "companyName", "companyId", city, state, "contactName", "pipelineStage", stage, "ownerName", source, "agentHold", commentary, "createdAt", "updatedAt")
         values ($1,$2,$3,$4,$5,$6,'CUSTOMER','Active',$7,'customer_list',true,$8,now(),now())`,
        ["c" + crypto.randomBytes(12).toString("hex"), e.name, cid, a.city || null, a.state || null, a.contact || null, owner,
         `[Godzilla 12/2/26] Had ${e.jobs} job(s) in FileMaker in 2026 but wasn't on the Customers list, so it was added (address/contact from the latest job). Owner ${owner} until Denise/Suzanne confirm.`]);
    }
    await c.query("COMMIT");
    console.log("Applied.");
  } catch (e) { await c.query("ROLLBACK"); throw e; }
}
await c.end();
