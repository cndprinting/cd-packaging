import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { verifyLead, scrub, type Verification } from "@/lib/lead-verify";

// Free lead verification (Simon 12/7/26; Benjy: "build the free one"). No AI, no paid data.
//   POST {id}                        run the checks and save the result on the lead
//   POST {id, accept: field}         copy a found website / city / state onto the lead, only if that field is blank
//   GET  ?id=                        the saved result
export const maxDuration = 60;

const LEAD = { id: true, companyName: true, website: true, city: true, state: true, contactEmail: true, endMarket: true, verifyVerdict: true, verifyAt: true, verifyData: true } as const;

async function gate() {
  const session = await getSession();
  if (!session) return { res: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const prisma = (await import("@/lib/prisma")).default;
  if (!prisma) return { res: NextResponse.json({ error: "Database not available" }, { status: 500 }) };
  const u = await prisma.user.findUnique({ where: { id: session.id }, select: { pipelineAccess: true } });
  if (!u?.pipelineAccess) return { res: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return { prisma, session };
}

const out = (l: any) => ({ id: l.id, website: l.website, city: l.city, state: l.state, verdict: l.verifyVerdict, at: l.verifyAt, data: l.verifyData ? JSON.parse(l.verifyData) as Verification : null });

export async function GET(request: NextRequest) {
  const g = await gate(); if (g.res) return g.res;
  const lead = await g.prisma.lead.findUnique({ where: { id: request.nextUrl.searchParams.get("id") || "" }, select: LEAD });
  if (!lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  return NextResponse.json(out(lead));
}

export async function POST(request: NextRequest) {
  const g = await gate(); if (g.res) return g.res;
  const prisma = g.prisma;
  const b = await request.json().catch(() => ({}));
  const lead = await prisma.lead.findUnique({ where: { id: String(b.id || "") }, select: LEAD });
  if (!lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 });

  if (b.accept) {
    // Never overwrite what a rep typed: only a blank field takes the found value.
    const field = String(b.accept);
    if (!["website", "city", "state"].includes(field)) return NextResponse.json({ error: "Can't fill that field" }, { status: 400 });
    if ((lead as any)[field]) return NextResponse.json({ error: `The lead already has a ${field}` }, { status: 409 });
    const data: Verification | null = lead.verifyData ? JSON.parse(lead.verifyData) : null;
    const p = data?.proposals.find((x) => x.field === field);
    if (!p) return NextResponse.json({ error: "Nothing found for that field" }, { status: 404 });
    data!.proposals = data!.proposals.filter((x) => x.field !== field);
    const saved = await prisma.lead.update({ where: { id: lead.id }, data: { [field]: scrub(p.value).slice(0, 200), verifyData: JSON.stringify(data) }, select: LEAD });
    return NextResponse.json(out(saved));
  }

  let v: Verification;
  try { v = await verifyLead(lead); }
  catch (e: any) { console.error("[lead-verify]", lead.id, e?.message); return NextResponse.json({ error: "Verification failed, try again" }, { status: 502 }); }
  const saved = await prisma.lead.update({ where: { id: lead.id }, data: { verifyVerdict: v.verdict, verifyAt: new Date(v.checkedAt), verifyData: JSON.stringify(v) }, select: LEAD });
  return NextResponse.json(out(saved));
}
