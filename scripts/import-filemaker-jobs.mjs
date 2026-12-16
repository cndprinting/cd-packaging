// Load Darrin's FileMaker job export into Godzilla as real jobs (Benjy 12/2/26, Jan 1 go-live).
//
// Every job comes in as COMPLETED history: status INVOICED, source "filemaker", dated the
// day it was entered in FileMaker. A job number that is already in Godzilla (Carrie
// entered it) is skipped, so her ticket is never overwritten. Safe to run again with a
// newer export: only job numbers that are not in Godzilla yet are added.
//
// Jobs still open at cutover: pass --open=<text file of job numbers>. Those come in (or
// are switched) to an open status so they can be finished in Godzilla.
//
// Usage (DATABASE_URL must be set explicitly; dry run unless --apply):
//   node scripts/import-filemaker-jobs.mjs "<2026 FileMaker jobs.xlsx>" [--apply] [--open=open.txt]
import fs from "fs";
import crypto from "crypto";
import pg from "pg";
import ExcelJS from "exceljs";

const [xlsx] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const APPLY = process.argv.includes("--apply");
const OPEN_FILE = (process.argv.find((a) => a.startsWith("--open=")) || "").slice(7);
if (!xlsx || !process.env.DATABASE_URL) { console.error('usage: DATABASE_URL=... node scripts/import-filemaker-jobs.mjs "<xlsx>" [--apply] [--open=file]'); process.exit(1); }

// ── Customer matching: same rules as scripts/customers-into-funnel.mjs ──
const SUFFIXES = /\b(incorporated|inc|llc|l l c|ltd|limited|corp|corporation|co|company|pllc|pa|plc|lp|llp|the)\b/g;
const norm = (n) => String(n || "").toLowerCase().replace(/&/g, " and ").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").replace(SUFFIXES, " ").replace(/\s+/g, "");
const ALIASES = {
  "Bloomin Brands": "Bloomin  Branda", "ALIGHT": "ALIGHT SOLUTIONS", "Morton Plant Mease Health Care Foundation": "Morton Plant Mease Foundation",
  "DERMAZONE LLC": "Dermazone Solutions, Inc", "DERMAZONE SOLUTIONS, LLC": "Dermazone Solutions, Inc", "DERMAZONE, LLC": "Dermazone Solutions, Inc", "DERMAZONE , LLC": "Dermazone Solutions, Inc", "DERMAZONE SOLUTIONS LLC": "Dermazone Solutions, Inc",
  "Tempaper  / COLOR CERT": "Tempaper", "SHINEON": "THATS NO MOON DBA SHINE ON", "Don Cesar": "Don Cesar Beach Resort",
  "Raymond James Investment Mgmt": "RAYMOND JAMES INVESTMENT MANAGEMENT", "CORONA BRUSHES": "Corona Brush", "Achieva": "ACHIEVA CREDIT UNION",
  "ROYAL ARUBA ALOE": "Aruba Aloe", "OPTIONS MEDICAL": "OPTIONS MEDICAL WEIGHT LOSS", "DDP Medical": "DDP Medical Supply", "BAYCARE / ST ANTHONY'S": "BAYCARE",
  "BGS Integrated Graphic Solutions, LLC": "Integrated Graphic Solutions", "BGS Integrated Graphics Solutions": "Integrated Graphic Solutions", "BURNT SUGAR COMEDY": "BURT SUGAR COMEDY",
};
const INTERNAL = /^(c\s*&\s*d\b|godzilla$|wikoff test)/i; // C&D's own jobs and tests go under the internal company
const aliasNorm = new Map(Object.entries(ALIASES).map(([a, b]) => [norm(a), norm(b)]));

// ── Cell helpers ──
const txt = (v) => {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") { if (v.richText) return v.richText.map((r) => r.text).join(""); if (v.text != null) return String(v.text); if (v.result != null) return txt(v.result); return ""; }
  return String(v);
};
const clean = (v) => txt(v).replace(/_x000B_/gi, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").trim();
const cut = (s, n) => (s && s.length > n ? s.slice(0, n) : s) || null;
const toDate = (v) => {
  if (v instanceof Date) return isNaN(+v) ? null : v;
  const m = txt(v).match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[1] - 1, +m[2]));
  return isNaN(+d) ? null : d;
};
// Dates in the sheet are calendar days; store them at noon UTC so they show as the same day in Florida.
const noon = (d) => (d ? new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12)) : null);
const num = (v) => { if (typeof v === "number") return v; const s = txt(v).replace(/[^0-9.\-]/g, ""); const n = parseFloat(s); return Number.isFinite(n) ? n : null; };
const int = (v) => { const n = num(v); return n == null ? null : Math.max(0, Math.min(2147483647, Math.round(n))); };
const cuid = () => "c" + crypto.randomBytes(12).toString("hex");
const title = (s) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

// ── People ──
// Rep on the job stays the rep FileMaker shows. Reps who left are marked so, which also
// keeps their old login (if any) from picking these jobs up by name.
function repOf(raw) {
  const s = clean(raw), k = s.toLowerCase();
  if (!k || /^benj[yi]/.test(k) || /^jessica/.test(k) || k === "house") return { name: "House", user: null };
  if (k.startsWith("suz")) return { name: "Suzanne Alvarez", user: "Suzanne Alvarez" };
  if (k.startsWith("barry")) return { name: "Barry Gervais", user: "Barry Gervais" };
  if (k.startsWith("bruce")) return { name: "Bruce Eberline", user: "Bruce Eberline" };
  if (k.startsWith("albert")) return { name: "Albert Waxman", user: "Albert Waxman" };
  if (k.startsWith("simon") || k.startsWith("shim")) return { name: "Shimmie Jacoby", user: "Shimmie Jacoby" };
  if (k.startsWith("nitay")) return { name: "Nitay Laor", user: "Nitay Laor" };
  if (k.startsWith("lee")) return { name: "Lee Zerfass (left)", user: null };
  if (k.startsWith("grace")) return { name: "Grace (left)", user: null };
  return { name: title(s).slice(0, 60), user: null };
}
const csrOf = (raw) => { const k = clean(raw).toLowerCase(); return k.startsWith("kelsey") ? "Kelsey Jacobsen" : k.startsWith("carrie") ? "Carrie Cady" : null; };
const JOB_TYPE = { "new order": "NEW_ORDER", "exact reprint": "EXACT_REPRINT", "reprint with changes": "REPRINT_WITH_CHANGES", "reprint new file supplied": "REPRINT_NEW_FILE" };

// ── Read the sheet ──
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(xlsx);
const ws = wb.worksheets[0];
const head = []; ws.getRow(1).eachCell({ includeEmpty: true }, (c, i) => { head[i] = txt(c.value).trim(); });
const col = (name) => { const i = head.indexOf(name); if (i < 0) throw new Error(`Column missing in the export: ${name}`); return i; };
const need = ["Job#", "Job Title", "Company", "Contact", "Customer Po", "Bindery Instructions", "COD", "CSR", "Description 1", "Due Date", "Estimate #", "Job Entered", "Job Type", "No. of Pages", "Old Job#", "Salesperson", "Sell Price", "Ship To", "QTY Ordered A"];
need.forEach(col);
const has = (name) => head.indexOf(name) >= 0;
const jobs = [], junk = [], dupes = [], seen = new Set();
ws.eachRow((row, n) => {
  if (n === 1) return;
  const g = (name) => (has(name) ? row.getCell(head.indexOf(name)).value : null);
  const raw = clean(g("Job#"));
  const m = raw.match(/^(\d{6})(\s*-\s*[dD])?$/);
  if (!m) { if (raw) junk.push(raw.slice(0, 40)); return; } // spill-over lines from a multi-line cell
  let jobNumber = m[1] + (m[2] ? "-D" : "");
  // FileMaker has a few numbers used twice for different jobs: the second one keeps its number plus "-2".
  if (seen.has(jobNumber)) { dupes.push(jobNumber); jobNumber = `${jobNumber}-2`; if (seen.has(jobNumber)) return; }
  seen.add(jobNumber);
  const s = (name, max = 4000) => cut(clean(g(name)), max);
  const entered = noon(toDate(g("Job Entered")));
  const due = noon(toDate(g("Due Date")));
  const desc = ["Description 1", "Description 2", "Description 3", "Description 4"].map((d) => clean(g(d))).filter(Boolean).join("\n");
  const name = s("Job Title", 300) || cut(desc.split("\n")[0], 300) || `Job ${jobNumber}`;
  const items = "ABCDEF".split("").map((L) => ({ description: clean(g(`Item ${L} Description`)), colors: clean(g(`Item ${L} Colors`)), cov: clean(g(`Item ${L} Ink Coverage`)), qty: int(g(`QTY Ordered ${L}`)) || 0 })).filter((i) => i.description || i.qty);
  const stockLines = ["A", "A1", "B", "B1", "C", "C1", "D", "D1"].map((L) => ({ size: clean(g(`Parent sheet size ${L}`)), qty: clean(g(`Parent Stock QTY ${L}`)), description: clean(g(`Stock Description ${L}`)) })).filter((r) => r.size || r.qty || r.description);
  const flag = (name) => !!clean(g(name));
  const cod = /\bCOD\b/i.test(clean(g("COD")));
  const ship2 = clean(g("Shippiing special instructions")) || clean(g("Shipping special instructions"));
  const special = clean(g("Special Instructions"));
  const codNote = clean(g("COD")).replace(/\bCOD\b/gi, "").trim();
  const text = `${name} ${desc}`;
  jobs.push({
    jobNumber, company: clean(g("Company")), name, description: cut(desc, 4000),
    quantity: int(g("QTY Ordered A")) || 0, dueDate: due, entered: entered || due || new Date(Date.UTC(2026, 0, 1, 12)),
    contactName: s("Contact", 120), customerPO: s("Customer Po", 60), estimateNumber: s("Estimate #", 40), lastJobNumber: s("Old Job#", 40),
    jobType: JOB_TYPE[clean(g("Job Type")).toLowerCase()] || null, numPages: /^\d{1,4}$/.test(clean(g("No. of Pages"))) ? +clean(g("No. of Pages")) : null,
    rep: repOf(g("Salesperson")), csr: csrOf(g("CSR")), price: num(g("Sell Price")) > 0 ? num(g("Sell Price")) : null,
    paymentTerms: cod ? "cod" : null, pressCheck: clean(g("Press Check")).toLowerCase() === "press check",
    productType: /\b(tuck|carton|cartons|box|boxes)\b/i.test(text) ? "FOLDING_CARTON" : "COMMERCIAL_PRINT",
    binderyNotes: cut([clean(g("Bindery Instructions")), clean(g("Other Bindery notes"))].filter(Boolean).join("\n"), 4000),
    wrap: flag("Wrap"), score: flag("Score"), fold: flag("Fold"), stitch: flag("Stitch"), perf: flag("Perf"), pad: flag("Padding"), drill: flag("Drill"), collate: flag("Collate"),
    prepressNotes: s("Pre Press Instructions"), pressNotes: s("Press Special Instructions"),
    generalNotes: cut([special, ship2 && `Shipping: ${ship2}`, codNote && `COD note: ${codNote}`].filter(Boolean).join("\n"), 4000),
    deliveryTo: s("Ship To", 2000), inkFront: cut(items[0]?.colors || clean(g("Item A Colors")), 120), stockDescription: cut(clean(g("Stock Description A")), 300),
    stockLines: stockLines.length ? stockLines : null,
    lines: items.length > 1 ? items : [],
  });
});

// ── Database ──
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
console.log(`${APPLY ? "APPLYING to" : "DRY RUN on"} ${new URL(process.env.DATABASE_URL).host}`);
const cos = (await c.query(`select id, name, type, "isActive" from "Company" where type in ('customer','internal') order by "isActive" desc, "createdAt" asc`)).rows;
const coBy = new Map(); for (const x of cos) if (x.type === "customer" && !coBy.has(norm(x.name))) coBy.set(norm(x.name), x); // active wins over archived
const internal = cos.find((x) => x.type === "internal");
const users = new Map((await c.query(`select id, name from "User" where "isActive"`)).rows.map((u) => [u.name, u.id]));
const existing = new Map((await c.query(`select id, "jobNumber", status, source from "Job"`)).rows.map((j) => [j.jobNumber.toUpperCase(), j]));
const openSet = new Set(OPEN_FILE ? fs.readFileSync(OPEN_FILE, "utf8").split(/[\s,;]+/).map((x) => x.trim().toUpperCase().replace(/\s*-\s*D$/, "-D")).filter(Boolean) : []);

const unmatched = new Map(), skipped = [], toAdd = [], archivedUsed = new Map(), reopen = [];
for (const j of jobs) {
  const was = existing.get(j.jobNumber.toUpperCase());
  if (was) {
    // Already in Godzilla. Entered by hand: leave it alone. Loaded history that is on the open list: reopen it.
    if (was.source === "filemaker" && was.status === "INVOICED" && openSet.has(j.jobNumber.toUpperCase())) reopen.push(was.id); else skipped.push(j.jobNumber);
    continue;
  }
  let co = INTERNAL.test(j.company) ? internal : coBy.get(aliasNorm.get(norm(j.company)) || norm(j.company));
  if (!co) { unmatched.set(j.company, (unmatched.get(j.company) || 0) + 1); continue; }
  if (!co.isActive) archivedUsed.set(co.name, (archivedUsed.get(co.name) || 0) + 1);
  toAdd.push({ ...j, companyId: co.id, open: openSet.has(j.jobNumber.toUpperCase()) });
}
const sum = toAdd.reduce((t, j) => t + (j.price || 0), 0);
console.log(`Rows read: ${jobs.length} jobs (${junk.length} spill-over lines ignored, ${dupes.length} job numbers used twice, second one loaded as "-2": ${dupes.join(", ") || "-"})`);
console.log(`Already in Godzilla, left alone: ${skipped.length}${skipped.length <= 20 ? ` -> ${skipped.join(", ")}` : ""}`);
console.log(`To add: ${toAdd.length} jobs, $${Math.round(sum).toLocaleString()} sell price; open: ${toAdd.filter((j) => j.open).length}; reopen: ${reopen.length}`);
const byRep = {}; for (const j of toAdd) byRep[j.rep.name] = (byRep[j.rep.name] || 0) + 1;
console.log(`By rep: ${Object.entries(byRep).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ")}`);
console.log(`On an archived customer: ${[...archivedUsed.values()].reduce((a, b) => a + b, 0)} jobs across ${archivedUsed.size} customers`);
console.log(`No customer match: ${[...unmatched.values()].reduce((a, b) => a + b, 0)} jobs across ${unmatched.size} names${unmatched.size ? "\n  " + [...unmatched.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} (${v})`).join("\n  ") : ""}`);
const missingUsers = [...new Set(toAdd.flatMap((j) => [j.rep.user, j.csr]).filter((n) => n && !users.has(n)))];
if (missingUsers.length) console.log(`No Godzilla login found for: ${missingUsers.join(", ")} (name is still kept on the job)`);

if (APPLY) {
  if (unmatched.size) { console.error("Stopped: every job needs a customer. Add the names above as customers (or aliases) first."); await c.end(); process.exit(1); }
  await c.query("BEGIN");
  try {
    let n = 0;
    for (const j of toAdd) {
      const status = j.open ? "ARTWORK_RECEIVED" : "INVOICED";
      const orderId = cuid(), jobId = cuid();
      await c.query(`insert into "Order" (id, "orderNumber", "poNumber", "companyId", status, priority, "dueDate", "totalAmount", "createdAt", "updatedAt") values ($1,$2,$3,$4,$5,'NORMAL',$6,$7,$8,now())`,
        [orderId, `FM-${j.jobNumber}`, j.customerPO, j.companyId, status, j.dueDate, j.price, j.entered]);
      const bv = Object.fromEntries(Object.entries({ wrap: j.wrap, score: j.score, fold: j.fold, stitch: j.stitch, perf: j.perf, pad: j.pad, drill: j.drill, collate: j.collate }).filter(([, v]) => v).map(([k]) => [k, ""]));
      await c.query(
        `insert into "Job" (id, "jobNumber", "orderId", name, description, status, priority, quantity, "dueDate", "csrId", "salesRepId", "repName", "productType", "quotedPrice",
           "jobType", "lastJobNumber", "customerPO", "estimateNumber", "paymentTerms", "contactName", "numPages", "stockDescription", "inkFront", "pressCheck",
           "binderyScore", "binderyPerf", "binderyDrill", "binderyPad", "binderyFold", "binderyStitch", "binderyCollate", "binderyWrap", "binderyNotes", "binderyValues",
           "deliveryTo", "enteredDate", "pressNotes", "prepressNotes", "generalNotes", "stockLines", source, "plantNotifiedAt", "createdAt", "updatedAt")
         values ($1,$2,$3,$4,$5,$6,'NORMAL',$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,'filemaker',$35,$35,now())`,
        [jobId, j.jobNumber, orderId, j.name, j.description, status, j.quantity, j.dueDate, (j.csr && users.get(j.csr)) || null, (j.rep.user && users.get(j.rep.user)) || null, j.rep.name, j.productType, j.price,
         j.jobType, j.lastJobNumber, j.customerPO, j.estimateNumber, j.paymentTerms, j.contactName, j.numPages, j.stockDescription, j.inkFront, j.pressCheck,
         j.score, j.perf, j.drill, j.pad, j.fold, j.stitch, j.collate, j.wrap, j.binderyNotes, Object.keys(bv).length ? JSON.stringify(bv) : null,
         j.deliveryTo, j.entered, j.pressNotes, j.prepressNotes, j.generalNotes, j.stockLines ? JSON.stringify(j.stockLines) : null]);
      let so = 0;
      for (const li of j.lines) await c.query(`insert into "JobLineItem" (id, "jobId", quantity, description, "inkSpec", "sortOrder", "createdAt") values ($1,$2,$3,$4,$5,$6,$7)`,
        [cuid(), jobId, li.qty, cut(li.description || "(no description)", 1000), cut([li.colors, li.cov].filter(Boolean).join(" / "), 200), so++, j.entered]);
      if (++n % 500 === 0) console.log(`  ${n} / ${toAdd.length}`);
    }
    for (const id of reopen) await c.query(`update "Job" set status = 'ARTWORK_RECEIVED', "updatedAt" = now() where id = $1`, [id]);
    await c.query("COMMIT");
    console.log(`Applied: ${toAdd.length} jobs added, ${reopen.length} reopened. Next: scripts/link-shipments.mts links Shayla's shipments to them.`);
  } catch (e) { await c.query("ROLLBACK"); throw e; }
}
await c.end();
