import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";

// Leads tab "Requote" (Benjy 12/23/26). The salesperson pastes the customer's email asking for
// changes. step "read": the AI works out what changed and we show it back, no prices.
// step "price": the engine prices what was shown and emails it to the person who clicked.
// Albert, Simon, Benjy and Nitay only. Nothing ever goes to the customer from here.
export const maxDuration = 60;

const DAILY_READS = 40; // across everyone, so a stuck button can't run up the AI bill
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return bad("Not logged in", 401);
  const { claimerForEmail, CLAIMERS, JESSICA_LIVE } = await import("@/lib/agent/sales-hold");
  const who = CLAIMERS.find((c) => c.key === claimerForEmail(session.email));
  if (!who) return bad("Only Albert, Simon, Benjy and Nitay can requote this way.", 403);
  const body = await req.json().catch(() => ({}));
  const id = String(body.id || ""), text = String(body.text || "").trim();
  const prisma: any = (await import("@/lib/prisma")).default;
  if (!prisma || !id) return bad("Missing lead");
  if (text.length < 15) return bad("Paste the customer's email first.");
  const lead = await prisma.lead.findUnique({ where: { id } });
  const { isFlexFamily } = await import("@/lib/agent/flex-review");
  if (!lead || !isFlexFamily(lead)) return bad("This isn't a flexible packaging lead.");
  if (JESSICA_LIVE.includes(lead.agentStatus || "")) return bad("Jessica is working this lead and answers the customer's replies herself. To take it over, set yourself as owner on the Leads tab, then requote.", 409);
  const fq = await import("@/lib/agent/flex-quote");
  const { logLine } = await import("@/lib/agent/agent");

  if (body.step === "price") {
    const arr = (v: any): string[] => (Array.isArray(v) ? v : []).map((x: any) => String(x).slice(0, 240)).slice(0, 12);
    const read = {
      options: Array.isArray(body.options) ? body.options.slice(0, fq.REQUOTE_MAX_OPTIONS) : [],
      changes: arr(body.changes), missing: arr(body.missing), questions: arr(body.questions), assumptions: arr(body.assumptions), not_in_price: arr(body.notInPrice),
      cannot_price_reason: "", other_items: "",
    };
    const r = await fq.requoteForRep(prisma, lead, who.owner, text, read);
    if (r.problem) return bad(r.problem, 409);
    return NextResponse.json({ ok: true, message: r.to === "Nitay" && who.owner !== "Nitay" ? "One option is over $10,000, so the requote went to Nitay to check first. Nothing went to the customer." : "The requote is on its way to your inbox, with a quote ready to send. Nothing went to the customer." });
  }

  // step "read"
  const start = new Date(); start.setUTCHours(start.getUTCHours() - 24);
  const recent = await prisma.lead.findMany({ where: { updatedAt: { gte: start }, agentLog: { contains: fq.REQUOTE_READ_LOG } }, select: { agentLog: true } });
  let reads = 0;
  for (const l of recent) { try { reads += (JSON.parse(l.agentLog || "[]") as any[]).filter((e) => String(e?.event || "").startsWith(fq.REQUOTE_READ_LOG) && new Date(e.at) >= start).length; } catch { /* skip */ } }
  if (reads >= DAILY_READS) return bad("The requote reader has hit today's limit. Ask Benjy or Nitay to price this one.", 429);
  const read = await fq.readFlexRequote(lead, text);
  if (!read) return bad("The AI reader is unavailable right now. Try again in a minute, or ask Nitay to price it.", 503);
  await prisma.lead.update({ where: { id }, data: { agentLog: logLine(lead.agentLog, `${fq.REQUOTE_READ_LOG} ${who.owner}`) } });
  return NextResponse.json({ ok: true, options: read.options, ...fq.requotePreview(read) });
}
