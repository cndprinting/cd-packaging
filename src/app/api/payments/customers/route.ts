import { NextRequest, NextResponse } from "next/server";
import { currentRepScope } from "@/lib/rep-scope";
import { getSession } from "@/lib/session";
import { AR_STANDALONE, DEPARTMENTS } from "@/lib/ar";
import { JOBS_LIVE_SINCE } from "@/lib/press-gate";
import { isLiveUser } from "@/lib/test-mode";

// Customer picker for New invoice (Benjy 11/7: every invoice must hang off the
// same customer record the rest of Godzilla uses, never a retyped name).
// GET ?q=  -> matching customers with their billing email and recent jobs.
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session || session.role === "CUSTOMER") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const q = (new URL(request.url).searchParams.get("q") || "").trim();
  // Shipping asks for contact matches too (Shayla 12/29/26: "Dawn Granese" must find Granese Graphics).
  const byContact = new URL(request.url).searchParams.get("contacts") === "1";
  const prisma = (await import("@/lib/prisma")).default;
  if (!prisma) return NextResponse.json({ customers: [] });
  // December test mode: customers a tester set up never show up for the live team.
  const hideTest = isLiveUser(session) ? { isTest: false } : {};
  // Spaces and punctuation don't matter (Shayla 12/2: "SHINEON" must find "THATS NO MOON DBA SHINE ON").
  const squashed = q.startsWith("##") ? "" : q.toLowerCase().replace(/[^a-z0-9]/g, "");
  let looseIds: string[] = [];
  if (squashed.length >= 3) {
    const rows: { id: string }[] = await (prisma as any).$queryRaw`SELECT id FROM "Company" WHERE type = 'customer' AND "isActive" = true AND regexp_replace(lower(name), '[^a-z0-9]', '', 'g') LIKE ${"%" + squashed + "%"} LIMIT 200`.catch(() => []);
    looseIds = rows.map((r) => r.id);
  }
  const sc = await currentRepScope();
  // A sales rep sees contacts only on their own accounts, so contact search is off for them.
  const contactHit = byContact && !sc && q.length >= 2 && !q.startsWith("##")
    ? [{ contacts: { some: { OR: [{ name: { contains: q, mode: "insensitive" as const } }, { email: { contains: q, mode: "insensitive" as const } }] } } }] : [];
  const nameWhere = q ? { OR: [{ name: { contains: q, mode: "insensitive" as const } }, ...(looseIds.length ? [{ id: { in: looseIds } }] : []), ...contactHit] } : {};
  const companies = await prisma.company.findMany({
    where: { type: "customer", isActive: true, ...hideTest, ...nameWhere },
    select: { id: true, name: true, address: true, city: true, state: true, zip: true, paymentTerms: true, paymentTermsBy: true, paymentTermsAt: true, hardProofDefault: true, contacts: { select: { name: true, email: true, isPrimary: true }, orderBy: { isPrimary: "desc" }, take: byContact ? 50 : 3 } },
    orderBy: { name: "asc" }, take: 25,
  });
  // How many match, so the picker can say "showing 25 of 2,462, keep typing" (Benjy 11/17).
  const total = await prisma.company.count({ where: { type: "customer", isActive: true, ...hideTest, ...nameWhere } });
  // Sales reps (11/24/26): any customer can still be picked by name for a new hand-off,
  // but contacts, terms and jobs show only on the rep's own accounts.
  const ids = companies.map((c) => c.id).filter((id) => !sc || sc.companyIds.includes(id));
  const jobs = ids.length ? await prisma.job.findMany({
    where: { order: { companyId: { in: ids } }, isTest: false, archivedAt: null, status: { notIn: ["CANCELLED"] as any }, ...(AR_STANDALONE ? { createdAt: { gte: JOBS_LIVE_SINCE } } : {}) },
    select: { id: true, order: { select: { companyId: true } }, jobNumber: true, name: true, quotedPrice: true, status: true, salesRep: { select: { name: true } }, createdAt: true },
    orderBy: { createdAt: "desc" }, take: 60,
  }).catch(() => []) : [];
  const out = companies.map((c) => sc && !sc.companyIds.includes(c.id) ? { id: c.id, name: c.name, where: [c.city, c.state].filter(Boolean).join(", "), address: null, email: null, contact: null, terms: null, termsBy: null, termsAt: null, proof: null, jobs: [] } : ({
    id: c.id, name: c.name, where: [c.city, c.state].filter(Boolean).join(", "),
    // Full mailing address for the shipping form (Benjy 11/17).
    address: [c.address, [c.city, [c.state, c.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")].filter(Boolean).join("\n") || null,
    email: c.contacts.find((x) => x.email)?.email || null, contact: c.contacts[0]?.name || null,
    // The contact the search matched, when the company name itself did not.
    matched: byContact && q && !c.name.toLowerCase().includes(q.toLowerCase()) ? (c.contacts.find((x) => (x.name || "").toLowerCase().includes(q.toLowerCase()) || (x.email || "").toLowerCase().includes(q.toLowerCase()))?.name || null) : null,
    terms: (c as any).paymentTerms || null, termsBy: (c as any).paymentTermsBy || null, termsAt: (c as any).paymentTermsAt || null, proof: (c as any).hardProofDefault || null,
    jobs: jobs.filter((j: any) => j.order?.companyId === c.id).slice(0, 10).map((j: any) => ({ id: j.id, jobNumber: j.jobNumber, name: j.name, quotedPrice: j.quotedPrice, status: j.status, rep: j.salesRep?.name || null })),
  }));
  // Sales reps for the manual commission pick (Benjy 11/7: Denise reads the
  // rep off Mary's estimate until jobs live in Godzilla). Jessica is the AI agent.
  const reps = await prisma.user.findMany({ where: { isActive: true, role: { in: ["SALES_REP", "SALES_MANAGER", "OWNER", "ADMIN", "GM"] }, email: { endsWith: "@cndprinting.com", not: "jwaxman@cndprinting.com" }, NOT: { name: { contains: "retired" } } }, select: { id: true, name: true, commissionPct: true }, orderBy: { name: "asc" } });
  return NextResponse.json({ customers: out, total, reps, standalone: AR_STANDALONE && !out.some((c) => c.jobs.length), departments: DEPARTMENTS });
}
