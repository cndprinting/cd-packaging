import { NextRequest, NextResponse } from "next/server";

// These jobs poll a mailbox, call Claude, and send email — they need room.
// With no limit declared they were killed at Vercel's ~15s default MID-RUN,
// so the next run started over and re-sent what had already gone out. That
// is why Mary got the same nudge repeatedly (Benjy 7/27). Pro allows 300s.
export const maxDuration = 300;

// Runs the inbound reply handler on a schedule (Benjy 6/26). Frequent cadence
// so the lead↔agent conversation feels responsive. Secured by CRON_SECRET when
// set; also callable manually for testing.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = request.headers.get("authorization");
    const key = request.nextUrl.searchParams.get("key");
    if (auth !== `Bearer ${secret}` && key !== secret) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }
  const prismaModule = await import("@/lib/prisma");
  const prisma = prismaModule.default;
  if (!prisma) return NextResponse.json({ error: "Database not available" }, { status: 500 });
  try {
    const { pollAgentInbox, pollMailerCityLeads } = await import("@/lib/agent/inbox");
    const result = await pollAgentInbox(prisma);
    // Sales review holds whose 4 work hours are up: Jessica starts (Benjy 12/13/26).
    let salesHoldsReleased = 0;
    try { const { releaseDueHolds } = await import("@/lib/agent/sales-hold"); salesHoldsReleased = await releaseDueHolds(prisma); }
    catch (e) { console.error("[Godzilla CRON] sales hold release failed", e); }
    let mailercity = { created: 0 };
    try { mailercity = await pollMailerCityLeads(prisma); } catch (e) { console.error("[Godzilla CRON] mailercity poll failed", e); }
    // Reps' own threads (email sent from inside Godzilla): pull replies onto the lead.
    try { const { pollRepInboxes } = await import("@/lib/rep-email"); const rr = await pollRepInboxes(prisma); if (rr.replies) console.log(`[Godzilla CRON] rep email replies: ${rr.replies} across ${rr.mailboxes} mailboxes`); }
    catch (e) { console.error("[Godzilla CRON] rep inbox poll failed", e); }
    return NextResponse.json({ ok: true, ...result, mailercityCreated: mailercity.created, salesHoldsReleased });
  } catch (e) {
    console.error("[Godzilla CRON] agent-inbox failed", e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
