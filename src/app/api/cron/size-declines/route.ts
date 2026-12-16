import { NextRequest, NextResponse } from "next/server";
import { getGraphClient, sendEmail } from "@/lib/email/graph-client";
import { declineReport, etParts, REPORT_JOB, REPORT_TO, scanSizeDeclines } from "@/lib/size-declines";

export const maxDuration = 300;

// Every morning: save the jobs Mary turned down for size the day before. On the 1st, also email
// Benjy last month's list. If the 1st fails, the next mornings try again. See src/lib/size-declines.ts.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if ((process.env.SIZE_DECLINES || "").toLowerCase() === "off") return NextResponse.json({ ok: true, skipped: "off" });
  const prisma: any = (await import("@/lib/prisma")).default;
  if (!prisma) return NextResponse.json({ error: "Database not available" }, { status: 500 });

  const now = new Date();
  let scan: any = null, scanError: string | null = null;
  try {
    const client = getGraphClient();
    if (!client) throw new Error("email is not set up");
    scan = await scanSizeDeclines(prisma, client, { now });
  } catch (e: any) { scanError = e?.message || "failed"; console.error("[size declines] scan failed", e); }

  let report: string | null = null;
  const t = etParts(now);
  const sent = await prisma.cronRun.findUnique({ where: { job: REPORT_JOB } });
  const s = sent ? etParts(new Date(sent.ranAt)) : null;
  if (t.d <= 5 && !(s && s.y === t.y && s.m === t.m) && (!scanError || t.d >= 3)) {
    const [y, m] = t.m === 1 ? [t.y - 1, 12] : [t.y, t.m - 1];
    const r = declineReport(await prisma.sizeDecline.findMany(), y, m);
    const warn = scanError ? `<p><b>Mary's mail couldn't be read this morning, so this list may be missing jobs.</b></p>` : "";
    const res = await sendEmail({ from: REPORT_TO, to: REPORT_TO, subject: r.subject, body: warn + r.html });
    if (res.success) await prisma.cronRun.upsert({ where: { job: REPORT_JOB }, create: { job: REPORT_JOB, ranAt: now }, update: { ranAt: now } });
    report = res.success ? "sent" : `failed: ${res.error}`;
  }
  console.log(`[Godzilla CRON] size declines ${JSON.stringify(scan)} ${scanError || ""} report=${report}`);
  return NextResponse.json({ ok: !scanError, scan, scanError, report }, { status: scanError ? 500 : 200 });
}
