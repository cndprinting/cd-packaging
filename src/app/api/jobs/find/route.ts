import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { repScope } from "@/lib/rep-scope";
import { isLiveUser } from "@/lib/test-mode";

// Previous Jobs find (Carrie 12/3/26): FileMaker's Find screen. Every box that is filled
// must match (AND); inside a box each word must appear in one of the places that box
// looks (job ticket, item lines, press runs, outside purchases). Searches every job in
// Godzilla, 2026 FileMaker history included. Sales reps still see only their own jobs.

// Apostrophes are ignored on both sides like FileMaker (Carrie 12/8/26): "Children's"
// finds "All Childrens Hospital" and the other way around.
const APOS = /['‘’`]/g;
const like = (expr: string) => `translate(${expr}, '''‘’\`', '') ILIKE $P`;
const LI = (col: string) => `EXISTS (SELECT 1 FROM "JobLineItem" x WHERE x."jobId" = j.id AND ${like(`x."${col}"`)})`;
const PR = (col: string) => `EXISTS (SELECT 1 FROM "PressRun" x WHERE x."jobId" = j.id AND ${like(`x."${col}"`)})`;
const PF = (col: string) => `EXISTS (SELECT 1 FROM "PurchaseFlag" x WHERE x."jobId" = j.id AND ${like(`x."${col}"`)})`;
const BV = (k: string) => like(`j."binderyValues"->>'${k}'`);

// Box -> where it looks. Keys are what the page sends.
const TEXT: Record<string, string[]> = {
  jobNumber: [like(`j."jobNumber"`)],
  customerPO: [like(`j."customerPO"`), like(`o."poNumber"`), LI("poNumber")],
  vendor: [PF("vendor"), like(`j."vendorInfo"`)],
  vendorDesc: [PF("description"), PF("notes"), like(`j."vendorInfo"`)],
  estimate: [like(`j."estimateNumber"`)],
  contact: [like(`j."contactName"`)],
  customer: [like(`c.name`)],
  address: [like(`c.address`), like(`c.city`), like(`c.state`), like(`c.zip`)],
  title: [like(`j.name`)],
  salesperson: [like(`j."repName"`), like(`sr.name`)],
  csr: [like(`cs.name`)],
  sheetSize: [like(`j."runningSize"`), like(`j."stockLines"::text`), PR("runningSize")],
  inkColors: [like(`j."inkFront"`), like(`j."inkBack"`), LI("inkSpec"), PR("inkSpec")],
  formSheet: [like(`j."runningSize"`), PR("runningSize")],
  item: [like(`j.description`), LI("description")],
  deliveryTo: [like(`j."deliveryTo"`)],
  drill: [BV("drill"), like(`j."binderyNotes"`)],
  stitching: [BV("stitch"), like(`j."binderyNotes"`)],
  folding: [BV("fold"), like(`j."binderyNotes"`)],
  inserting: [like(`j."binderyNotes"`), like(`j."binderyOther"`), like(`j."routeTasks"`)],
  otherNotes: [like(`j."binderyOther"`), BV("other"), like(`j."binderyNotes"`), like(`j."generalNotes"`)],
  die: [like(`j."dieNumber"`)],
  paper: [like(`j."stockDescription"`), like(`j."stockLines"::text`)],
  parentSize: [like(`j."stockLines"::text`)],
  press: [like(`j."pressAssignment"`), PR("press"), like(`j."routeStatus"`), like(`j."dieCutterCode"`)],
  prepress: [like(`j."prepressNotes"`)],
  shipTo: [like(`j."generalNotes"`), like(`j."deliveryTo"`), like(`j."deliveryPackaging"`)],
  bindery: [like(`j."binderyNotes"`), like(`j."binderyOther"`)],
  pressInstr: [like(`j."pressNotes"`)],
};
// Number boxes: exact match ($N), sizes within a hundredth.
const near = (expr: string) => `ABS(${expr} - $N) < 0.01`;
const NUM: Record<string, string[]> = {
  width: [near(`j."finishedWidth"`), near(`j."flatSizeWidth"`), `EXISTS (SELECT 1 FROM "JobLineItem" x WHERE x."jobId" = j.id AND ABS(x."finishedWidth" - $N) < 0.01)`],
  length: [near(`j."finishedHeight"`), near(`j."flatSizeHeight"`), `EXISTS (SELECT 1 FROM "JobLineItem" x WHERE x."jobId" = j.id AND ABS(x."finishedHeight" - $N) < 0.01)`],
  pages: [`j."numPages" = $N`],
  numberUp: [`j."numberUp" = $N`, `EXISTS (SELECT 1 FROM "PressRun" x WHERE x."jobId" = j.id AND x."numberUp" = $N)`],
  qty: [`j.quantity = $N`, `j."deliveryQty" = $N`, `EXISTS (SELECT 1 FROM "JobLineItem" x WHERE x."jobId" = j.id AND x.quantity = $N)`],
};

const DONE = ["SHIPPED", "DELIVERED", "INVOICED"];
const esc = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);
const toNum = (s: string) => {
  const t = s.trim();
  const mixed = t.match(/^(\d+)\s+(\d+)\/(\d+)$/); // 8 1/2
  if (mixed) return +mixed[1] + +mixed[2] / +mixed[3];
  const frac = t.match(/^(\d+)\/(\d+)$/);
  if (frac) return +frac[1] / +frac[2];
  const n = Number(t.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session || session.role === "CUSTOMER" || session.role === "VENDOR") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const prisma = (await import("@/lib/prisma")).default;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  const where: string[] = [];
  const params: unknown[] = [];
  const add = (v: unknown) => { params.push(v); return `$${params.length}`; };

  for (const [k, places] of Object.entries(TEXT)) {
    const raw = typeof body[k] === "string" ? (body[k] as string).trim() : "";
    if (!raw) continue;
    // Each word must be found (FileMaker-style), in any of the box's places.
    // Commas separate words too ("500,occ,main").
    const words = raw.replace(APOS, "").split(/[\s,;]+/).filter(Boolean);
    for (const word of words.slice(0, 8)) {
      const p = add(`%${esc(word)}%`);
      where.push(`(${places.map((s) => s.split("$P").join(p)).join(" OR ")})`);
    }
  }
  const bad: string[] = [];
  for (const [k, places] of Object.entries(NUM)) {
    const raw = typeof body[k] === "string" ? (body[k] as string).trim() : "";
    if (!raw) continue;
    const n = toNum(raw);
    if (n === null) { bad.push(k); continue; }
    const p = add(n);
    where.push(`(${places.map((s) => s.split("$N").join(p)).join(" OR ")})`);
  }
  if (bad.length) return NextResponse.json({ error: `Numbers only in: ${bad.join(", ")}` }, { status: 400 });
  // "Cancelled tickets only" (Suzanne 12/4/26): works on its own or with other boxes.
  if (body.cancelled === "1") where.push(`j."archivedAt" IS NOT NULL`);
  if (!where.length) return NextResponse.json({ error: "Fill in at least one box." }, { status: 400 });

  if (isLiveUser(session)) where.push(`j."isTest" = false`);
  const sc = await repScope(prisma, session);
  if (!prisma) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  if (sc) where.push(`j.id = ANY(${add(sc.jobIds)}::text[])`);

  const sql = `
    SELECT j.id, j."jobNumber", j.name, j.quantity, j.status, j."routeStatus", j."isTest", j."archivedAt",
           COALESCE(j."enteredDate", j."createdAt") AS entered, j."dueDate",
           c.id AS "companyId", c.name AS company, cs.name AS csr, COALESCE(sr.name, j."repName") AS rep,
           COUNT(*) OVER () AS total
    FROM "Job" j
    JOIN "Order" o ON o.id = j."orderId"
    LEFT JOIN "Company" c ON c.id = o."companyId"
    LEFT JOIN "User" cs ON cs.id = j."csrId"
    LEFT JOIN "User" sr ON sr.id = j."salesRepId"
    WHERE ${where.join(" AND ")}
    ORDER BY COALESCE(j."enteredDate", j."createdAt") DESC
    LIMIT 500`;
  try {
    const rows: any[] = await prisma!.$queryRawUnsafe(sql, ...params);
    const day = (d: Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : "");
    return NextResponse.json({
      total: rows.length ? Number(rows[0].total) : 0,
      jobs: rows.map((r) => ({
        id: r.id, jobNumber: r.jobNumber, name: r.name, quantity: r.quantity, isTest: r.isTest,
        entered: day(r.entered), due: day(r.dueDate), companyId: r.companyId, company: r.company || "", csr: r.csr || "", rep: r.rep || "",
        // Darrin's words, same as the customer page.
        // Cancelled tickets are archived, not deleted (Suzanne 12/4/26), and still found here.
        status: r.archivedAt ? "Cancelled" : DONE.includes(r.status) ? "DEL" : r.status === "PACKED" ? "COMP" : r.routeStatus || "New",
      })),
    });
  } catch (e) {
    console.error("[Godzilla] jobs find failed", e);
    return NextResponse.json({ error: "Search failed. Try fewer boxes." }, { status: 500 });
  }
}
