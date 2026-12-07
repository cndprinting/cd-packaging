import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { getSession } from "@/lib/session";
import { normCompany } from "@/lib/lead-company";
import { NEW_LEAD } from "@/lib/lead-gate";

// Lead import (Simon 12/7/26): reps bring their own lists in from Excel, CSV or a
// Google Sheet. Step 1 (parse) reads the sheet and guesses which column is which;
// step 2 (create) adds the leads. Phone numbers are never imported: reps find the
// right number when they work the lead. Each new lead is then researched on the web
// (see /api/leads/research) to fill its Company profile.
export const maxDuration = 60;

const IMPORT_FIELDS: [string, string][] = [
  ["", "Skip this column"], ["companyName", "Company"], ["website", "Website"], ["contactName", "Contact name"], ["firstName", "Contact first name"],
  ["lastName", "Contact last name"], ["contactTitle", "Contact title"], ["contactEmail", "Contact email"], ["city", "City"], ["state", "State"],
  ["endMarket", "End market / industry"], ["productCategory", "Product category"], ["volume", "Volume"], ["tags", "Tags"], ["notes", "Notes"], ["ownerName", "Owner (rep)"],
];
const KNOWN = new Set(IMPORT_FIELDS.map(([k]) => k));

function guess(h: string): string {
  const s = h.toLowerCase().trim();
  if (/phone|mobile|cell|\btel\b|fax/.test(s)) return ""; // phones are never imported
  if (/e-?mail/.test(s)) return "contactEmail";
  if (/^first|first ?name/.test(s)) return "firstName";
  if (/^last|last ?name|surname/.test(s)) return "lastName";
  if (/title|position|job ?role|^role$/.test(s)) return "contactTitle";
  if (/contact|full ?name|^name$|person/.test(s)) return "contactName";
  if (/web|url|domain|site/.test(s)) return "website";
  if (/company|brand|business|account|organi[sz]ation|^co\.?$/.test(s)) return "companyName";
  if (/city|town/.test(s)) return "city";
  if (/^st$|state|province/.test(s)) return "state";
  if (/industry|market|vertical|segment/.test(s)) return "endMarket";
  if (/product|category/.test(s)) return "productCategory";
  if (/volume|annual|qty|quantity/.test(s)) return "volume";
  if (/tag|list|source/.test(s)) return "tags";
  if (/owner|rep\b|assigned|salesperson/.test(s)) return "ownerName";
  if (/note|comment|about|description|summary/.test(s)) return "notes";
  return "";
}

const cellText = (v: unknown): string => {
  if (v && typeof v === "object") {
    const o = v as any;
    if ("result" in o) return cellText(o.result);
    if ("text" in o) return cellText(o.text);
    if (Array.isArray(o.richText)) return o.richText.map((t: any) => t.text).join("");
    if (o instanceof Date) return o.toISOString().slice(0, 10);
    if ("hyperlink" in o) return String(o.hyperlink);
  }
  return String(v ?? "").trim();
};

async function readSheet(buf: Buffer, csv: boolean): Promise<string[][]> {
  const wb = new ExcelJS.Workbook();
  if (csv) {
    const { Readable } = await import("stream");
    await wb.csv.read(Readable.from(buf));
  } else await wb.xlsx.load(buf as any);
  const sheet = wb.worksheets[0];
  if (!sheet) return [];
  const out: string[][] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const vals: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, col) => { vals[col - 1] = cellText(cell.value); });
    out.push(Array.from(vals, (v) => v ?? ""));
  });
  return out;
}

async function gate() {
  const session = await getSession();
  if (!session) return { error: "Unauthorized", status: 401 as const };
  const prisma = (await import("@/lib/prisma")).default;
  if (!prisma) return { error: "Database not available", status: 500 as const };
  const u = await prisma.user.findUnique({ where: { id: session.id }, select: { pipelineAccess: true } });
  if (!u?.pipelineAccess) return { error: "Forbidden", status: 403 as const };
  return { session, prisma };
}

const t = (v: unknown, max = 200) => { const s = String(v ?? "").trim().slice(0, max); return s || null; };
const site = (v: string | null) => (!v ? null : /^https?:\/\//i.test(v) ? v : `https://${v.replace(/^\/+/, "")}`);
const domainOf = (v: string | null | undefined) => String(v || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#]/)[0];

export async function POST(request: NextRequest) {
  const g = await gate();
  if ("error" in g) return NextResponse.json({ error: g.error }, { status: g.status });
  const { prisma, session } = g;

  // Step 1: read the sheet (an uploaded file, or a Google Sheet link shared as "anyone with the link").
  if ((request.headers.get("content-type") || "").includes("multipart/form-data") || request.nextUrl.searchParams.get("step") === "parse") {
    let rows: string[][] = [];
    try {
      if ((request.headers.get("content-type") || "").includes("multipart/form-data")) {
        const fd = await request.formData();
        const file = fd.get("file") as File | null;
        if (!file) return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
        if (file.size > 5 * 1024 * 1024) return NextResponse.json({ error: "That file is over 5 MB. Split it into smaller sheets." }, { status: 400 });
        const name = file.name.toLowerCase();
        if (!/\.(xlsx|csv)$/.test(name)) return NextResponse.json({ error: "Upload an Excel (.xlsx) or CSV file. In Google Sheets: File > Download > .xlsx or .csv." }, { status: 400 });
        rows = await readSheet(Buffer.from(await file.arrayBuffer()), name.endsWith(".csv"));
      } else {
        const b = await request.json().catch(() => ({}));
        const id = String(b.sheetUrl || "").match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1];
        if (!id) return NextResponse.json({ error: "Paste a Google Sheets link (docs.google.com/spreadsheets/...)." }, { status: 400 });
        const gid = String(b.sheetUrl).match(/[#&?]gid=(\d+)/)?.[1];
        const r = await fetch(`https://docs.google.com/spreadsheets/d/${id}/export?format=csv${gid ? `&gid=${gid}` : ""}`, { redirect: "follow" });
        const ct = r.headers.get("content-type") || "";
        if (!r.ok || ct.includes("text/html")) return NextResponse.json({ error: "Godzilla can't open that sheet. In Google Sheets click Share and set it to \"Anyone with the link\", or download it as .xlsx and upload the file." }, { status: 400 });
        rows = await readSheet(Buffer.from(await r.arrayBuffer()), true);
      }
    } catch (e) {
      console.error("[Godzilla] lead import parse failed", (e as Error).message);
      return NextResponse.json({ error: "Could not read that file. Save it as .xlsx or .csv and try again." }, { status: 400 });
    }
    rows = rows.filter((r) => r.some((c) => c));
    if (rows.length < 2) return NextResponse.json({ error: "The sheet needs a header row and at least one lead." }, { status: 400 });
    const headers = rows[0].map((h, i) => h || `Column ${i + 1}`);
    const data = rows.slice(1, 1001).map((r) => headers.map((_, i) => r[i] || ""));
    const mapping = headers.map(guess);
    // Only one column per field (the first match wins), except notes which can combine.
    const seen = new Set<string>();
    mapping.forEach((m, i) => { if (m && m !== "notes" && seen.has(m)) mapping[i] = ""; else if (m) seen.add(m); });
    return NextResponse.json({ headers, rows: data, mapping, fields: IMPORT_FIELDS, truncated: rows.length - 1 > 1000, phoneColumns: headers.filter((h) => /phone|mobile|cell|\btel\b|fax/i.test(h)) });
  }

  // Step 2: create the leads.
  const b = await request.json().catch(() => ({}));
  const headers: string[] = Array.isArray(b.headers) ? b.headers : [];
  const rows: string[][] = Array.isArray(b.rows) ? b.rows.slice(0, 1000) : [];
  const mapping: string[] = (Array.isArray(b.mapping) ? b.mapping : []).map((m: any) => (KNOWN.has(String(m)) ? String(m) : ""));
  if (!mapping.includes("companyName")) return NextResponse.json({ error: "Pick which column is the Company." }, { status: 400 });
  const defaultOwner = t(b.ownerName, 40) || "TBD";
  const agentMayEmail = b.agentMayEmail === true;

  // What's already in Godzilla: every lead and every customer record, by name and website.
  const [leads, companies] = await Promise.all([
    prisma.lead.findMany({ select: { companyName: true, website: true, pipelineStage: true, ownerName: true } }),
    prisma.company.findMany({ where: { type: "customer" }, select: { name: true, website: true } }),
  ]);
  const byName = new Map<string, string>();
  for (const l of leads as any[]) byName.set(normCompany(l.companyName), `already in the funnel (${String(l.pipelineStage).toLowerCase()}${l.ownerName ? `, ${l.ownerName}` : ""})`);
  for (const c of companies as any[]) if (!byName.has(normCompany(c.name))) byName.set(normCompany(c.name), "already a customer");
  const byDomain = new Map<string, string>();
  for (const l of leads as any[]) { const d = domainOf(l.website); if (d) byDomain.set(d, `same website as ${l.companyName}`); }
  for (const c of companies as any[]) { const d = domainOf(c.website); if (d && !byDomain.has(d)) byDomain.set(d, `same website as customer ${c.name}`); }

  const created: { id: string; companyName: string }[] = [];
  const skipped: { companyName: string; reason: string }[] = [];
  for (const r of rows) {
    const v: Record<string, string> = {};
    const notes: string[] = [];
    mapping.forEach((m, i) => {
      const cell = String(r[i] ?? "").trim();
      if (!m || !cell) return;
      if (m === "notes") notes.push(`${headers[i]}: ${cell}`);
      else if (!v[m]) v[m] = cell;
    });
    const companyName = t(v.companyName);
    if (!companyName) { if (Object.keys(v).length) skipped.push({ companyName: "(blank)", reason: "no company name" }); continue; }
    const key = normCompany(companyName);
    const website = site(t(v.website));
    const dup = byName.get(key) || (domainOf(website) ? byDomain.get(domainOf(website)) : undefined);
    if (dup) { skipped.push({ companyName, reason: dup }); continue; }
    const contactName = t(v.contactName) || t([v.firstName, v.lastName].filter(Boolean).join(" "));
    const email = t(v.contactEmail)?.toLowerCase() || null;
    const validEmail = email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
    const state = t(v.state, 40);
    const lead = await prisma.lead.create({
      data: {
        companyName, website, endMarket: t(v.endMarket, 80), productCategory: t(v.productCategory, 80),
        city: t(v.city, 80), state: state ? (state.length <= 3 ? state.toUpperCase() : state) : null,
        contactName, contactTitle: t(v.contactTitle, 120), contactEmail: validEmail,
        volume: t(v.volume, 80), tags: t(v.tags, 200), commentary: notes.length ? notes.join("\n").slice(0, 4000) : null,
        ownerName: t(v.ownerName, 40) || defaultOwner,
        source: "prospecting", pipelineStage: "LEAD", stage: NEW_LEAD,
        agentHold: !agentMayEmail, // imported leads are not cold-emailed by the agent unless the rep says so
        profileStatus: b.research === true ? "queued" : null, createdBy: session.id,
        ...(contactName || validEmail ? { contacts: { create: [{ name: contactName || validEmail!, title: t(v.contactTitle, 120), email: validEmail, sort: 0 }] } } : {}),
      },
      select: { id: true, companyName: true },
    });
    created.push(lead);
    byName.set(key, "listed twice in this sheet");
    if (domainOf(website)) byDomain.set(domainOf(website), `same website as ${companyName} in this sheet`);
  }
  await prisma.activityLog.create({ data: { userId: session.id, action: "LEADS", details: `${session.name} imported ${created.length} lead(s), skipped ${skipped.length}` } }).catch(() => {});
  return NextResponse.json({ created, skipped });
}
