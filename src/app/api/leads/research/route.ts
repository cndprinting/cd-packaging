import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { researchLead, PROFILE_SELECT, leadResearchOn } from "@/lib/lead-research";

// Research one lead on the web and fill its Company profile (Simon 12/7/26).
// The import screen calls this for each new lead; the lead's "Research" button too.
export const maxDuration = 300;

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!leadResearchOn()) return NextResponse.json({ error: "Company research is turned off" }, { status: 403 });
  const prisma = (await import("@/lib/prisma")).default;
  if (!prisma) return NextResponse.json({ error: "Database not available" }, { status: 500 });
  const u = await prisma.user.findUnique({ where: { id: session.id }, select: { pipelineAccess: true } });
  if (!u?.pipelineAccess) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const b = await request.json().catch(() => ({}));
  const id = String(b.id || "");
  if (!id) return NextResponse.json({ error: "Which lead?" }, { status: 400 });
  const r = await researchLead(prisma, id);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.error === "Lead not found" ? 404 : 502 });
  return NextResponse.json({ lead: r.lead });
}

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const prisma = (await import("@/lib/prisma")).default;
  if (!prisma) return NextResponse.json({ error: "Database not available" }, { status: 500 });
  const u = await prisma.user.findUnique({ where: { id: session.id }, select: { pipelineAccess: true } });
  if (!u?.pipelineAccess) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const id = request.nextUrl.searchParams.get("id") || "";
  const lead = await prisma.lead.findUnique({ where: { id }, select: PROFILE_SELECT as any });
  if (!lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  return NextResponse.json({ lead });
}
