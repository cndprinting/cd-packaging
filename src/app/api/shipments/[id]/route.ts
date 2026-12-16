import { NextRequest, NextResponse } from "next/server";
import { repScope, repSeesShipment } from "@/lib/rep-scope";
import { getSession } from "@/lib/session";
import { shipmentEmail, type NotifyKind } from "@/lib/shipping";
import { deliveryLabel, jobTallies, onShipmentOut, syncFreight } from "@/lib/shipping-server";
import { isShipGroup } from "@/lib/ship-groups";
import { linesQty } from "@/lib/ship-qty";
import { jobFollowsShipment, jobUndoShipment } from "@/lib/ship-job";

const RELEASE_ROLES = ["OWNER", "GM", "ADMIN", "ACCOUNTING"];
const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// PUT    -> update a shipment (status, tracking, dates, links). COD shipments
//           can't be marked shipped until the linked invoice is paid, unless
//           override=true (Shayla confirmed payment some other way).
// POST   -> { action: "notify", kind: "shipdate" | "tracking", note?, preview? }
//           emails the customer from the sender's own mailbox.
// DELETE -> remove a shipment that has not gone out yet.

const OUT = ["PICKED_UP", "IN_TRANSIT", "DELIVERED"];
const remaining = (i: { total: number; paidAmount: number | null }) => Math.max(0, Math.round((i.total - (i.paidAmount || 0)) * 100) / 100);

async function ctx(params: Promise<{ id: string }>) {
  const session = await getSession();
  if (!session || session.role === "CUSTOMER" || session.role === "VENDOR") return { error: NextResponse.json({ error: "Unauthorized" }, { status: 403 }) };
  const prisma = (await import("@/lib/prisma")).default;
  if (!prisma) return { error: NextResponse.json({ error: "Database not configured" }, { status: 500 }) };
  const { id } = await params;
  const s = await prisma.shipment.findUnique({ where: { id }, include: { items: true } });
  if (!s) return { error: NextResponse.json({ error: "Shipment not found" }, { status: 404 }) };
  // Sales reps: only shipments on their own jobs, accounts and prospects (11/24/26).
  const sc = await repScope(prisma, session);
  if (!repSeesShipment(sc, s as any)) return { error: NextResponse.json({ error: "That account isn't assigned to you." }, { status: 403 }) };
  return { session, prisma, s };
}

// GET -> everything the packing slip prints (Shayla 11/18).
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await ctx(params); if ("error" in c) return c.error;
  const { prisma, s } = c;
  const co = s.companyId ? await prisma.company.findUnique({ where: { id: s.companyId }, select: { name: true, address: true, city: true, state: true, zip: true, phone: true } }) : null;
  const job = s.jobId ? await prisma.job.findUnique({ where: { id: s.jobId }, select: { jobNumber: true, name: true, customerPO: true, contactName: true, quantity: true } as any }) as any : null;
  return NextResponse.json({ shipment: s, company: co, job, label: await deliveryLabel(prisma, s) });
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await ctx(params); if ("error" in c) return c.error;
  const { prisma, s } = c;
  const b = await request.json();
  const data: Record<string, unknown> = {};
  const str = (k: string, max = 200) => { if (k in b) data[k] = b[k] ? String(b[k]).trim().slice(0, max) : null; };
  const date = (k: string) => { if (k in b) data[k] = b[k] ? new Date(b[k]) : null; };
  // "$60", "1,200" and " 45.50 " all count (Shayla 11/20: a typed $ used to save a blank).
  const bad: string[] = [];
  const num = (k: string, int = false) => {
    if (!(k in b)) return;
    const raw = b[k] === null || b[k] === undefined ? "" : String(b[k]).replace(/[$,\s]/g, "");
    if (raw === "") { data[k] = null; return; }
    const n = Number(raw);
    if (!Number.isFinite(n)) { bad.push(k); return; }
    data[k] = int ? Math.round(n) : n;
  };
  ["carrier", "trackingNumber", "poNumber", "contactName", "destination", "notes"].forEach((k) => str(k));
  str("shipTo", 500); str("jobNumber", 60);
  // Tie to the job ticket (Benjy 11/19): an explicit pick, or a typed number that matches one.
  if ("jobId" in b || "jobNumber" in b) {
    let job: any = null;
    if (b.jobId) { job = await prisma.job.findUnique({ where: { id: String(b.jobId) }, select: { id: true, jobNumber: true, customerPO: true, isTest: true, order: { select: { companyId: true, poNumber: true } } } as any }); if (job?.isTest) job = null; }
    else if (b.jobNumber) {
      const hits = await prisma.job.findMany({ where: { isTest: false, jobNumber: { equals: String(b.jobNumber).trim(), mode: "insensitive" } } as any, select: { id: true, jobNumber: true, customerPO: true, order: { select: { companyId: true, poNumber: true } } } });
      job = hits.find((h: any) => !s.companyId || h.order?.companyId === s.companyId) || null;
    }
    data.jobId = job?.id || null;
    if (job) {
      data.jobNumber = job.jobNumber;
      if (!s.poNumber && !b.poNumber && (job.customerPO || job.order?.poNumber)) data.poNumber = job.customerPO || job.order?.poNumber;
      if (!s.invoiceId && !b.invoiceId) {
        const inv = await prisma.invoice.findFirst({ where: { jobId: job.id, status: { notIn: ["cancelled", "draft"] } }, orderBy: { createdAt: "desc" }, select: { id: true, invoiceNumber: true } });
        if (inv) { data.invoiceId = inv.id; data.invoiceNumber = inv.invoiceNumber; }
      }
    }
  }
  if ("contactEmail" in b) data.contactEmail = b.contactEmail ? String(b.contactEmail).trim().toLowerCase() : null;
  ["targetShipDate", "shipDate", "estimatedDelivery", "actualDelivery"].forEach(date);
  num("cartons", true); num("pallets", true); num("weight"); num("freightCost");
  if (bad.length) return NextResponse.json({ error: `Not a number: ${bad.map((k) => ({ freightCost: "shipping cost", weight: "weight", cartons: "cartons", pallets: "pallets" } as Record<string, string>)[k] || k).join(", ")}` }, { status: 400 });
  if (Array.isArray(b.items)) {
    await prisma.shipmentItem.deleteMany({ where: { shipmentId: s.id } });
    const rows = b.items.filter((i: any) => i?.description).map((i: any) => ({ shipmentId: s.id, description: String(i.description).slice(0, 200), quantity: Number(i.quantity) || 0, boxes: i.boxes ? String(i.boxes).slice(0, 80) : null, pallet: Number.isInteger(Number(i.pallet)) && Number(i.pallet) > 0 && Number(i.pallet) < 1000 ? Number(i.pallet) : null }));
    if (rows.length) await prisma.shipmentItem.createMany({ data: rows });
    // Less than what's left on the job is a partial (Shayla 11/18).
    const jid = (s as any).kind === "job" ? s.jobId : null;
    if (jid && !("isPartial" in b && b.isPartial)) {
      const qty = linesQty(rows);
      const tl = (await jobTallies(prisma, [jid])).get(jid);
      // The tally already counts the new lines, so anything still left means this one is a partial.
      if (tl && qty) data.isPartial = tl.remaining > 0;
    }
  }
  // A person's tick or untick always wins; otherwise new line quantities decide it (Shayla 12/4/26).
  if ("isPartial" in b && (b.partialSetByHand || !Array.isArray(b.items))) data.isPartial = !!b.isPartial;
  if ("cod" in b) data.cod = !!b.cod;
  if ("shipGroup" in b) data.shipGroup = isShipGroup(b.shipGroup) ? b.shipGroup : null; // To ship section (Caden 12/7/26)
  if ("invoiceId" in b) {
    if (!b.invoiceId) { data.invoiceId = null; data.invoiceNumber = null; }
    else {
      const inv = await prisma.invoice.findUnique({ where: { id: String(b.invoiceId) }, select: { invoiceNumber: true, companyId: true } });
      if (!inv) return NextResponse.json({ error: "Invoice not found" }, { status: 400 });
      if (inv.companyId && s.companyId && inv.companyId !== s.companyId) return NextResponse.json({ error: "That invoice belongs to a different customer" }, { status: 400 });
      data.invoiceId = String(b.invoiceId); data.invoiceNumber = inv.invoiceNumber;
    }
  }
  if (b.status) {
    const goingOut = OUT.includes(b.status) && !OUT.includes(s.status);
    const cod = "cod" in b ? !!b.cod : s.cod;
    const invId = (data.invoiceId as string | null | undefined) ?? s.invoiceId;
    // COD waits for Denise's OK (Shayla 11/18), or a paid invoice.
    if (goingOut && cod && !b.override && !s.codReleasedAt) {
      const inv = invId ? await prisma.invoice.findUnique({ where: { id: invId }, select: { status: true, total: true, paidAmount: true, invoiceNumber: true } }) : null;
      const paid = inv ? inv.status === "paid" || remaining(inv) <= 0 : false;
      if (!paid) return NextResponse.json({ error: s.codRequestedAt ? `COD: still waiting on accounting's OK to release (asked ${new Date(s.codRequestedAt).toLocaleDateString("en-US")}).` : "COD: ask accounting to release it first (the \"Ask Denise to release\" button).", cod: true }, { status: 409 });
    }
    data.status = b.status;
    if (goingOut && !s.shipDate && !("shipDate" in b)) data.shipDate = new Date();
    if (b.status === "DELIVERED" && !s.actualDelivery && !("actualDelivery" in b)) data.actualDelivery = new Date();
    // Put back: drop the dates Godzilla filled in (they carry a time), keep ones Shayla typed.
    const auto = (d: Date | null) => !!d && d.toISOString().slice(11) !== "00:00:00.000Z";
    if (s.status === "DELIVERED" && b.status !== "DELIVERED" && auto(s.actualDelivery) && !("actualDelivery" in b)) data.actualDelivery = null;
    if (s.status !== "PREPARING" && b.status === "PREPARING" && auto(s.shipDate) && !("shipDate" in b)) data.shipDate = null;
  }
  let shipment: any = await prisma.shipment.update({ where: { id: s.id }, data, include: { items: true } });
  // Freight cost onto the invoice's freight line (Shayla 11/18).
  const isJob = ((s as any).kind || "job") === "job";
  if (isJob && ("freightCost" in b || "invoiceId" in b || "invoiceId" in data)) { await syncFreight(prisma, s.id, c.session.name); shipment = await prisma.shipment.findUnique({ where: { id: s.id }, include: { items: true } }); }
  // It just went out: tell accounting so they can bill it now (Denise 11/18).
  if (isJob && !OUT.includes(s.status) && OUT.includes(shipment.status) && !s.billingNotifiedAt) {
    try { await notifyBilling(prisma, shipment, c.session); } catch (e) { console.error("billing notice failed", e); }
  }
  // Hard proof / prototype / samples went out: move what it carries (Benjy 11/19).
  if (!isJob && !OUT.includes(s.status) && OUT.includes(shipment.status)) {
    try { await onShipmentOut(prisma, shipment, c.session); } catch (e) { console.error("shipment out effects failed", e); }
  }
  // Move the job with its shipment (a partial doesn't ship the whole job), and back again when the
  // shipment is put back (Shayla 12/16/26).
  if (isJob) {
    try {
      const steps = ["PREPARING", "PICKED_UP", "IN_TRANSIT", "DELIVERED"];
      const putBack = !!b.status && s.status !== shipment.status && (shipment.status === "PREPARING" || (s.status === "DELIVERED" && steps.includes(shipment.status)));
      const nowPartial = !!b.partialSetByHand && !s.isPartial && shipment.isPartial;
      if (putBack || nowPartial) await jobUndoShipment(prisma, shipment.jobId, c.session);
      else if (b.status || s.isPartial !== shipment.isPartial || s.jobId !== shipment.jobId) await jobFollowsShipment(prisma, shipment);
    } catch (e) { console.error("job status from shipment failed", e); }
  }
  return NextResponse.json({ shipment });
}

// Ship-date / tracking emails (Shayla 11/24/26): several addresses allowed, and the
// salesperson is copied automatically so she stops writing sales a separate email.
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i;
const emailList = (v: unknown) => [...new Set(String(v || "").split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];
/** Who sells this: the job's rep; for a prototype / samples to a prospect, the lead's owner. Jessica (Benjy's AI assistant) and House go to Benjy. */
async function salesCopy(prisma: any, s: any): Promise<{ name: string; email: string }[]> {
  const out: { name: string; email: string }[] = [];
  const add = (u: any) => { const e = String(u?.email || "").toLowerCase(); if (/@cndprinting\.com$/.test(e) && !out.some((o) => o.email === e)) out.push({ name: u.name || e, email: e }); };
  if (s.jobId) { const j = await prisma.job.findUnique({ where: { id: s.jobId }, select: { salesRep: { select: { name: true, email: true } } } }).catch(() => null); add(j?.salesRep); }
  let leadId = s.leadId || null;
  if (!leadId && s.prototypeId) { const p = await prisma.prototype.findUnique({ where: { id: s.prototypeId }, select: { leadId: true } }).catch(() => null); leadId = p?.leadId || null; }
  if (!out.length && leadId) {
    const l = await prisma.lead.findUnique({ where: { id: leadId }, select: { ownerName: true } }).catch(() => null);
    const o = String(l?.ownerName || "").trim().toLowerCase();
    if (o && o !== "tbd") {
      const u = ["jessica", "house"].includes(o)
        ? await prisma.user.findFirst({ where: { email: { equals: "bwaxman@cndprinting.com", mode: "insensitive" } }, select: { name: true, email: true } })
        : await prisma.user.findFirst({ where: { isActive: true, name: { startsWith: o, mode: "insensitive" }, email: { endsWith: "@cndprinting.com" } }, select: { name: true, email: true } });
      add(u);
    }
  }
  return out;
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await ctx(params); if ("error" in c) return c.error;
  const { session, prisma, s } = c;
  const b = await request.json();
  if (b.action === "cod_request" || b.action === "cod_release") return codAction(prisma, session, s, b);
  if (b.action !== "notify") return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  const kind: NotifyKind = b.kind === "tracking" ? "tracking" : "shipdate";
  if (kind === "shipdate" && !s.targetShipDate) return NextResponse.json({ error: "Set a target ship date first" }, { status: 400 });
  if (kind === "tracking" && !s.trackingNumber && !/local|pickup/i.test(s.carrier || "")) return NextResponse.json({ error: "Add the tracking number first" }, { status: 400 });
  const toList = emailList(b.to || s.contactEmail);
  const sales = await salesCopy(prisma, s);
  const me = String(session.email || "").toLowerCase();
  const ccList = (b.cc !== undefined ? emailList(b.cc) : sales.map((x) => x.email)).filter((e) => !toList.includes(e) && e !== me);
  const to = toList.join(", "), cc = ccList.join(", ");
  const { subject, html } = shipmentEmail(s, kind, { name: session.name, email: session.email }, b.note ? String(b.note).slice(0, 2000) : undefined);
  if (b.preview) return NextResponse.json({ to, cc, sales, subject, html });
  if (!toList.length) return NextResponse.json({ error: "Add the customer's email first" }, { status: 400 });
  const bad = [...toList, ...ccList].find((e) => !EMAIL_RE.test(e));
  if (bad) return NextResponse.json({ error: `"${bad}" isn't a valid email address. Separate several with commas.` }, { status: 400 });
  const { sendEmail } = await import("@/lib/email/graph-client");
  // From the sender's own mailbox, so customer replies come back to her.
  const r = await sendEmail({ from: session.email, to: toList, cc: ccList.length ? ccList : undefined, subject, body: html });
  if (!r.success) return NextResponse.json({ error: r.error || "Email failed" }, { status: 502 });
  const line = `${new Date().toLocaleString("en-US", { timeZone: "America/New_York" })}: ${kind === "tracking" ? "tracking" : "ship date"} email to ${to}${cc ? ` (copy: ${cc})` : ""} by ${session.name}`;
  const shipment = await prisma.shipment.update({ where: { id: s.id }, data: { notifiedAt: new Date(), notifyLog: `${s.notifyLog ? s.notifyLog + "\n" : ""}${line}`.slice(-4000), contactEmail: s.contactEmail || to }, include: { items: true } });
  return NextResponse.json({ ok: true, to, shipment });
}

// Accounting's "it went out" notice (Denise 11/18): customer, job, what went,
// what's left, shipping cost, and the invoice, so she can bill without the ticket.
async function notifyBilling(prisma: any, s: any, session: any) {
  await prisma.shipment.update({ where: { id: s.id }, data: { billingNotifiedAt: new Date() } });
  if (/^QA-/i.test(s.jobNumber || "")) return; // test jobs
  const qty = linesQty(s.items);
  const tl = s.jobId ? (await jobTallies(prisma, [s.jobId])).get(s.jobId) : null;
  const inv = s.invoiceId ? await prisma.invoice.findUnique({ where: { id: s.invoiceId }, select: { invoiceNumber: true, total: true, paidAmount: true, status: true } }) : null;
  const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const how = s.status === "DELIVERED" ? "was delivered" : "shipped";
  const rows: [string, string][] = [
    ["Customer", esc(s.customerName || "")],
    ["Job #", esc(s.jobNumber || "-")],
    ["Customer PO", esc(s.poNumber || "-")],
    ["Shipment", esc(s.shipmentNumber)],
    ["Quantity", qty ? `${qty.toLocaleString()}${tl && tl.ordered ? ` (${tl.shipped.toLocaleString()} of ${tl.ordered.toLocaleString()} delivered${tl.remaining > 0 ? `, ${tl.remaining.toLocaleString()} still to ship` : ", job complete"})` : ""}` : "-"],
    ["Shipping cost", s.freightCost ? `${money(s.freightCost)}${s.freightNote ? ` (${esc(s.freightNote)})` : ""}` : "None entered"],
    ["Carrier", `${esc(s.carrier || "-")}${s.trackingNumber ? `, tracking ${esc(s.trackingNumber)}` : ""}`],
    ["Invoice", inv ? `${esc(inv.invoiceNumber)}, ${inv.status === "paid" ? "paid" : `${money(Math.max(0, inv.total - (inv.paidAmount || 0)))} open`}` : "Not linked"],
  ];
  if (s.cod) rows.push(["COD", s.codReleasedBy ? `released by ${esc(s.codReleasedBy)}` : "yes"]);
  const subject = `${s.status === "DELIVERED" ? "Delivered" : "Shipped"}: ${s.customerName || ""}${s.jobNumber ? ` job ${s.jobNumber}` : ""}${s.isPartial ? " (partial)" : ""}`;
  const body = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;"><p>${esc(s.customerName || "")}${s.jobNumber ? ` job ${esc(s.jobNumber)}` : ""} ${how}${s.isPartial ? " (partial delivery)" : ""}. Ready to bill.</p><table style="border-collapse:collapse;">${rows.map(([k, v]) => `<tr><td style="padding:3px 16px 3px 0;color:#666;">${k}</td><td>${v}</td></tr>`).join("")}</table><p><a href="https://packaging.cndprinting.com/dashboard/invoices">Open Invoices</a> &middot; <a href="https://packaging.cndprinting.com/dashboard/shipping">Open Shipping</a></p></div>`;
  const acct = await prisma.user.findMany({ where: { role: "ACCOUNTING", isActive: true }, select: { id: true, email: true } });
  if (!acct.length) return;
  const { sendEmail } = await import("@/lib/email/graph-client");
  await sendEmail({ from: session.email, to: acct.map((u: any) => u.email), subject, body }).catch(() => {});
  for (const u of acct) await prisma.notification.create({ data: { userId: u.id, type: "shipped", actorName: session.name, title: subject, url: "/dashboard/shipping" } }).catch(() => {});
}

// COD (Shayla 11/18): she tells Denise, the CSR and the rep it's done (with any
// shipping cost); Denise gives the OK; then it can go.
async function codAction(prisma: any, session: any, s: any, b: any) {
  const { sendEmail } = await import("@/lib/email/graph-client");
  const job = s.jobId ? await prisma.job.findUnique({ where: { id: s.jobId }, select: { name: true, csr: { select: { email: true } }, salesRep: { select: { email: true } } } }) : null;
  const what = `${esc(s.customerName || "")}${s.jobNumber ? `, job ${esc(s.jobNumber)}` : ""}${job?.name ? ` (${esc(job.name)})` : ""}`;
  const link = "https://packaging.cndprinting.com/dashboard/shipping";
  if (b.action === "cod_request") {
    if (!s.cod) return NextResponse.json({ error: "This shipment isn't marked COD" }, { status: 400 });
    const acct = await prisma.user.findMany({ where: { role: "ACCOUNTING", isActive: true }, select: { id: true, email: true } });
    const to = [...new Set([...acct.map((u: any) => u.email), job?.csr?.email, job?.salesRep?.email].filter(Boolean))] as string[];
    const cost = Number(s.freightCost) || 0;
    if (to.length) await sendEmail({ from: session.email, to, subject: `COD ready to release: ${s.customerName || ""}${s.jobNumber ? ` job ${s.jobNumber}` : ""}`, body: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;"><p>${what} is done and ready to go out. It's COD.</p><p>${cost > 0 ? `Shipping cost: <b>$${cost.toFixed(2)}</b>.` : "No shipping cost on it."}${s.invoiceNumber ? ` Invoice ${esc(s.invoiceNumber)}.` : ""}</p>${b.note ? `<p>${esc(b.note)}</p>` : ""}<p>Denise, click <b>OK to release</b> on the shipment when it's good to go. <a href="${link}">Open Shipping</a></p></div>` }).catch(() => {});
    for (const u of acct) await prisma.notification.create({ data: { userId: u.id, type: "cod", actorName: session.name, title: `COD ready to release: ${s.customerName || ""}${s.jobNumber ? ` job ${s.jobNumber}` : ""}`, url: "/dashboard/shipping" } }).catch(() => {});
    const shipment = await prisma.shipment.update({ where: { id: s.id }, data: { codRequestedAt: new Date(), codRequestedBy: session.name, codRequestedEmail: session.email }, include: { items: true } });
    return NextResponse.json({ ok: true, shipment, emailed: to });
  }
  if (!RELEASE_ROLES.includes(session.role)) return NextResponse.json({ error: "Only accounting releases COD shipments" }, { status: 403 });
  const shipment = await prisma.shipment.update({ where: { id: s.id }, data: { codReleasedAt: new Date(), codReleasedBy: session.name }, include: { items: true } });
  if (s.codRequestedEmail) await sendEmail({ from: session.email, to: [s.codRequestedEmail], subject: `OK to release: ${s.customerName || ""}${s.jobNumber ? ` job ${s.jobNumber}` : ""}`, body: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;"><p>${what} is OK to ship or deliver. (${esc(session.name)})</p><p><a href="${link}">Open Shipping</a></p></div>` }).catch(() => {});
  return NextResponse.json({ ok: true, shipment });
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await ctx(params); if ("error" in c) return c.error;
  const { prisma, s } = c;
  if (OUT.includes(s.status)) return NextResponse.json({ error: "This shipment already went out; change its status instead" }, { status: 400 });
  await prisma.shipment.delete({ where: { id: s.id } });
  return NextResponse.json({ ok: true });
}
