import { NextRequest, NextResponse } from "next/server";
import { BASE_URL, shell } from "@/lib/ar";
import { cleanAnswers, dropBlankRows, missing, splitSecrets } from "@/lib/credit-app";
import { sealJson } from "@/lib/credit-app-crypto";
import { findOpenApp } from "@/lib/credit-app-server";
import { sendEmail } from "@/lib/email/graph-client";

// The customer's side of the credit application (Benjy 12/11/26). No login: the link token is
// the key (24 random bytes), good for 30 days, and works once. Nothing they type is logged.

const bad = (error: string, status = 400, extra: Record<string, unknown> = {}) => NextResponse.json({ error, ...extra }, { status });
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const NOTIFY = (process.env.CREDIT_APP_NOTIFY || "dnessmith@cndprinting.com").split(",").map((e) => e.trim()).filter(Boolean);

async function db() { return (await import("@/lib/prisma")).default as any; }

export async function GET(req: NextRequest) {
  const prisma = await db();
  const r = await findOpenApp(prisma, req.nextUrl.searchParams.get("t") || "");
  if ("error" in r) return r.error;
  const a = r.app;
  if (!a.openedAt) await prisma.creditApp.update({ where: { id: a.id }, data: { openedAt: new Date() } });
  const co = a.companyId ? await prisma.company.findUnique({ where: { id: a.companyId }, select: { phone: true, address: true, city: true, state: true, zip: true } }) : null;
  const files = await prisma.creditAppFile.findMany({ where: { appId: a.id }, select: { id: true, kind: true, name: true, size: true } });
  return NextResponse.json({ app: { customerName: a.customerName, contactName: a.contactName, expiresAt: a.expiresAt, company: co, files } });
}

export async function POST(req: NextRequest) {
  const prisma = await db();
  const body = await req.json().catch(() => null);
  if (!body) return bad("Could not read the form. Please try again.");
  const r = await findOpenApp(prisma, String(body.t || ""));
  if ("error" in r) return r.error;
  const a = r.app;

  const answers = dropBlankRows(cleanAnswers(body.answers));
  const gaps = missing(answers);
  if (gaps.length) return bad(gaps[0][1], 400, { missing: gaps });

  let sealed: string | null = null;
  const { masked, secrets } = splitSecrets(answers);
  try { sealed = Object.keys(secrets).length ? sealJson(secrets) : null; }
  catch (e) { console.error("[credit-app] encryption not set up", (e as Error).message); return bad("We couldn't save the form securely. Nothing was sent. Please call C&D at 727-572-9999.", 500); }

  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || null;
  const now = new Date();
  const ok = await prisma.creditApp.updateMany({ where: { id: a.id, status: "sent" }, data: {
    status: "submitted", submittedAt: now, answers: masked as any, secret: sealed,
    signedName: answers.sign.name, signedTitle: answers.sign.title, signedAt: now, signedIp: ip, signedAgent: (req.headers.get("user-agent") || "").slice(0, 300),
    log: `${a.log ? a.log + "\n" : ""}${now.toLocaleString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}: Filled in and signed online by ${answers.sign.name} (${answers.sign.title})${ip ? ` from ${ip}` : ""}`.slice(-8000),
  } });
  if (!ok.count) return bad("Thank you. This credit application has already been sent to C&D.", 409, { submitted: true });

  // Tell Denise (and whoever sent it). No SSNs or account numbers in email, ever.
  try {
    const files = await prisma.creditAppFile.count({ where: { appId: a.id } });
    const to = [...new Set([...NOTIFY, a.sentByEmail].filter((e): e is string => !!e && /@cndprinting\.com$/i.test(e)).map((e) => e.toLowerCase()))];
    const from = a.sentByEmail && /@cndprinting\.com$/i.test(a.sentByEmail) ? a.sentByEmail : NOTIFY[0];
    if (to.length) await sendEmail({ from, to, subject: `Credit application received: ${a.customerName}`, body: shell(`
      <h2 style="margin:0 0 8px;">Credit application received</h2>
      <p style="color:#333;font-size:15px;"><strong>${esc(answers.company.name)}</strong> filled in and signed the credit application online.</p>
      <p style="color:#333;font-size:15px;">Signed by ${esc(answers.sign.name)}, ${esc(answers.sign.title)}. ${answers.trade.length} trade reference${answers.trade.length === 1 ? "" : "s"}, ${answers.banks.length} bank${answers.banks.length === 1 ? "" : "s"}, ${answers.guarantors.length} personal guarantor${answers.guarantors.length === 1 ? "" : "s"}${files ? `, ${files} file${files === 1 ? "" : "s"} attached` : ", no files attached"}.</p>
      <a href="${BASE_URL}/dashboard/invoices?credit=${a.id}" style="display:inline-block;background:#ED1C24;color:white;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;margin-top:8px;">Open it in Godzilla</a>`) });
  } catch (e) { console.error("[credit-app] notify failed", (e as Error).message); }

  return NextResponse.json({ ok: true });
}
