import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { BASE_URL, shell } from "@/lib/ar";
import { canCredit, CREDIT_EXPIRE_DAYS, mergeSecrets } from "@/lib/credit-app";
import { cryptoReady, newCreditToken, openJson } from "@/lib/credit-app-crypto";
import { theirEmail, withContact } from "@/lib/customer-contact";
import { sendEmail } from "@/lib/email/graph-client";

// Credit applications, staff side (Benjy 12/11/26). Owners and accounting only: send the
// link, see who has filled it in, read what came back. Full SSNs and account numbers only
// on "Show full numbers", and every time that happens it goes in the app's log.

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const stamp = () => new Date().toLocaleString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const addLog = (log: string | null | undefined, line: string) => `${log ? log + "\n" : ""}${stamp()}: ${line}`.slice(-8000);
const linkFor = (token: string) => `${BASE_URL}/credit-app/${token}`;

async function ctx() {
  const session = await getSession();
  if (!session || !canCredit(session.role)) return { error: bad("Credit applications are open to owners and accounting only", 403) };
  const prisma: any = (await import("@/lib/prisma")).default;
  if (!prisma) return { error: bad("Database not available", 500) };
  return { session, prisma };
}

function inviteHtml(app: any, senderName: string) {
  const first = String(app.contactName || "").trim().split(/\s+/)[0];
  return shell(`
    <p style="color:#333;font-size:15px;">${first ? `Hi ${esc(first)},` : "Hello,"}</p>
    <p style="color:#333;font-size:15px;">Please fill out our credit application for ${esc(app.customerName)} online. It takes about 15 minutes, and you sign it at the end. No printing or scanning.</p>
    <p style="color:#333;font-size:15px;">Have these ready: your federal tax ID, two or more trade references, your bank's name and phone number, and (if you're tax exempt) your sales tax exemption card. You can also attach a current financial statement and last year's tax return.</p>
    <a href="${linkFor(app.token)}" style="display:inline-block;background:#ED1C24;color:white;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;margin:8px 0 16px;">Fill out the credit application</a>
    <p style="color:#666;font-size:14px;">The link is good for ${CREDIT_EXPIRE_DAYS} days. Your information is encrypted and seen only by our accounting team. Questions? Reply to this email or call Denise Nessmith at 727-403-6330.</p>
    <p style="color:#333;font-size:15px;">${esc(senderName)}<br/>C&amp;D Printing Co.</p>`);
}

const listRow = (a: any) => ({
  id: a.id, companyId: a.companyId, customerName: a.customerName, contactName: a.contactName, sentTo: a.sentTo, sentBy: a.sentBy,
  status: a.status === "sent" && new Date(a.expiresAt) < new Date() ? "expired" : a.status,
  createdAt: a.createdAt, openedAt: a.openedAt, submittedAt: a.submittedAt, expiresAt: a.expiresAt, signedName: a.signedName,
});

export async function GET(req: NextRequest) {
  const c = await ctx(); if ("error" in c) return c.error;
  const { prisma, session } = c;
  const sp = req.nextUrl.searchParams;

  // Customer search for the Send box: name, contact and email filled in from past records.
  const cq = (sp.get("customers") || "").trim();
  if (cq) {
    const found = await prisma.company.findMany({
      where: { isActive: true, isTest: false, type: { not: "internal" }, name: { contains: cq, mode: "insensitive" } }, orderBy: { name: "asc" }, take: 12,
      select: { id: true, name: true, city: true, state: true, phone: true, contacts: { orderBy: { isPrimary: "desc" }, select: { name: true, email: true } } },
    });
    // New accounts are usually still prospects, so Leads are searched too (Benjy 12/18/26).
    const leads = await prisma.lead.findMany({ where: { companyId: null, companyName: { contains: cq, mode: "insensitive" } }, orderBy: { companyName: "asc" }, take: 8, select: { id: true, companyName: true, city: true, state: true, contactName: true, contactEmail: true } }).catch(() => []);
    const customers = await withContact(prisma, found);
    const have = new Set(customers.map((c: any) => String(c.name).toLowerCase()));
    return NextResponse.json({ customers: [...customers, ...leads.filter((l: any) => !have.has(String(l.companyName).toLowerCase())).map((l: any) => ({ id: `lead-${l.id}`, lead: true, name: l.companyName, city: l.city, state: l.state, contactName: l.contactName || "", contactEmail: l.contactEmail || "" }))] });
  }

  const id = sp.get("id");
  if (id) {
    const a = await prisma.creditApp.findUnique({ where: { id }, include: { files: { select: { id: true, kind: true, name: true, size: true, contentType: true, createdAt: true } } } });
    if (!a) return bad("Not found", 404);
    let answers = a.answers;
    if (sp.get("reveal") === "1" && a.secret) {
      try { answers = mergeSecrets(a.answers, openJson(a.secret) || {}); }
      catch { return bad("Could not unlock the full numbers (encryption key problem). Nothing was changed.", 500); }
      await prisma.creditApp.update({ where: { id }, data: { log: addLog(a.log, `Full numbers shown to ${session.name}`) } });
    }
    const { secret: _s, token: _t, ...rest } = a;
    return NextResponse.json({ app: { ...rest, ...listRow(a), answers, hasSecret: !!a.secret, link: a.status === "sent" ? linkFor(a.token) : null } });
  }

  const apps = await prisma.creditApp.findMany({ orderBy: { createdAt: "desc" }, take: 300 });
  return NextResponse.json({ apps: apps.map(listRow) });
}

export async function POST(req: NextRequest) {
  const c = await ctx(); if ("error" in c) return c.error;
  const { prisma, session } = c;
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");
  const from = /@cndprinting\.com$/i.test(session.email || "") ? session.email : "dnessmith@cndprinting.com";

  if (action === "send") {
    if (!cryptoReady()) return bad("Credit apps aren't set up on this server yet (missing encryption key)", 500);
    const customerName = String(body.customerName || "").trim().slice(0, 200);
    const contactName = String(body.contactName || "").trim().slice(0, 120) || null;
    const to = theirEmail(body.email);
    if (!customerName) return bad("Customer name is required");
    if (!to) return bad(/@cndprinting\.com$/i.test(String(body.email || "")) ? "Send it to the customer's email, not a C&D address" : "Enter the customer's email address");
    let companyId: string | null = body.companyId ? String(body.companyId) : null;
    if (companyId && !(await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } }))) companyId = null;
    if (!companyId) {
      const same = await prisma.company.findFirst({ where: { name: { equals: customerName, mode: "insensitive" }, isActive: true }, select: { id: true } });
      companyId = same?.id || null;
    }
    const app = await prisma.creditApp.create({ data: {
      token: newCreditToken(), companyId, customerName, contactName, sentTo: to, sentBy: session.name, sentByEmail: session.email,
      expiresAt: new Date(Date.now() + CREDIT_EXPIRE_DAYS * 86400000), log: addLog(null, `Sent to ${to} by ${session.name}`),
    } });
    const r = await sendEmail({ from, to, subject: `Credit application: ${customerName} | C&D Printing`, body: inviteHtml(app, session.name) });
    if (!r.success) {
      await prisma.creditApp.delete({ where: { id: app.id } });
      return bad(r.error || "The email didn't go out. Nothing was saved; try again.", 502);
    }
    return NextResponse.json({ ok: true, id: app.id, to });
  }

  const id = String(body.id || "");
  const a = id ? await prisma.creditApp.findUnique({ where: { id } }) : null;
  if (!a) return bad("Not found", 404);

  if (action === "resend") {
    if (a.status !== "sent") return bad("This one is already filled in or cancelled");
    const to = theirEmail(body.email) || a.sentTo;
    const app = await prisma.creditApp.update({ where: { id }, data: { sentTo: to, expiresAt: new Date(Date.now() + CREDIT_EXPIRE_DAYS * 86400000), log: addLog(a.log, `Sent again to ${to} by ${session.name}`) } });
    const r = await sendEmail({ from, to, subject: `Credit application: ${a.customerName} | C&D Printing`, body: inviteHtml(app, session.name) });
    if (!r.success) return bad(r.error || "The email didn't go out", 502);
    return NextResponse.json({ ok: true, to });
  }

  if (action === "cancel") {
    if (a.status !== "sent") return bad("Only an app that hasn't been filled in can be cancelled");
    await prisma.creditApp.update({ where: { id }, data: { status: "cancelled", log: addLog(a.log, `Cancelled by ${session.name}; the link no longer works`) } });
    return NextResponse.json({ ok: true });
  }

  return bad("Unknown action");
}
