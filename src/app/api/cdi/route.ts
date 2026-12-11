import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { BASE_URL, floridaTax, newPayToken, round2 } from "@/lib/ar";
import { nextInvoiceNumber } from "@/lib/press-gate";
import { CDI_COMMISSION_PCT, CDI_EXPIRE_DAYS, CDI_MARKUP, CDI_MIN_SALE, CDI_PEOPLE, cdiAccess, cdiOwner, flTax, lineText, money, priceLine, sellPrice, totals, unitMoney, RUN_LABEL, type CdiLine, type Run } from "@/lib/cdi";

// C&D Industries (Benjy 12/11/26): estimates and orders for sourced items.
// draft -> sent -> won (draft invoice in Denise's list) -> [paid] -> ordered -> transit -> shipped
// Nobody can mark it ordered from Martin until Denise has the money.

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const day = (v: unknown) => (/^20\d{2}-\d{2}-\d{2}$/.test(String(v || "")) ? new Date(`${v}T12:00:00.000Z`) : null);
const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max) || null;
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const OUT = ["PICKED_UP", "IN_TRANSIT", "DELIVERED"];

async function ctx() {
  const session = await getSession();
  if (!session || !cdiAccess(session)) return { error: bad("C&D Industries isn't open to this login", 403) };
  const prisma: any = (await import("@/lib/prisma")).default;
  if (!prisma) return { error: bad("Database not available", 500) };
  return { session, prisma, owner: cdiOwner(session) };
}

/**
 * What sales gets (Benjy 12/11/26): selling prices only. Cost, markup and margin never leave the
 * server for anyone but Benjy and Nitay, so prices go out already marked up.
 */
const salesItem = (i: any) => ({ ...i, issue: null, note: null, updatedBy: null, prices: Object.fromEntries(Object.entries(i.prices || {}).map(([run, t]: any) => [run, Object.fromEntries(Object.entries(t || {}).map(([q, c]) => [q, sellPrice(Number(c), CDI_MARKUP)]))])) });
// markupPct becomes "how far from our list price", so an estimate an owner repriced still previews right.
const salesOrder = ({ cost: _c, ...o }: any) => ({ ...o, markupPct: o.markupPct === CDI_MARKUP ? 0 : ((100 + o.markupPct) / (100 + CDI_MARKUP) - 1) * 100, lines: (o.lines as any[]).map(({ cost: _l, ...l }) => l) });

/** Money in: the whole invoice, or just the deposit when an owner allowed 50% down. */
function isPaid(o: any, inv: any) {
  if (!inv || ["draft", "cancelled"].includes(inv.status)) return false;
  const left = round2(inv.total - (inv.paidAmount || 0));
  return left <= 0.01 || (o.payTerms === "deposit50" && !!inv.depositPaid);
}

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
/** Their email, never one of ours. */
const theirEmail = (v: unknown) => { const e = String(v || "").split(/[,;]/)[0].trim().toLowerCase(); return EMAIL.test(e) && !e.endsWith("@cndprinting.com") ? e : null; };

/**
 * Who to fill in (Benjy 12/11/26): whoever the last C&D Industries estimate went to, then the
 * contact on file. No email on file: their newest invoice, shipment or pipeline card.
 */
async function withContact(prisma: any, found: any[]) {
  const ids = found.map((c) => c.id);
  if (!ids.length) return [];
  const has = { companyId: { in: ids }, contactEmail: { contains: "@" } }, pick = { companyId: true, contactEmail: true }, newest = { createdAt: "desc" as const };
  const [cdi, inv, ship, leads] = await Promise.all([
    prisma.cdiOrder.findMany({ where: has, select: { ...pick, contactName: true }, orderBy: { updatedAt: "desc" } }),
    prisma.invoice.findMany({ where: has, select: pick, orderBy: newest }),
    prisma.shipment.findMany({ where: has, select: { ...pick, contactName: true }, orderBy: newest }),
    prisma.lead.findMany({ where: { contactEmail: { contains: "@" }, OR: [{ companyId: { in: ids } }, ...found.map((c) => ({ companyName: { equals: c.name, mode: "insensitive" } }))] }, select: { ...pick, companyName: true, contactName: true }, orderBy: newest }),
  ]);
  return found.map(({ contacts, ...c }) => {
    const mine = (rows: any[]) => rows.find((x) => (x.companyId ? x.companyId === c.id : String(x.companyName || "").toLowerCase() === c.name.toLowerCase()) && theirEmail(x.contactEmail));
    const last = mine(cdi), onFile = contacts.find((x: any) => theirEmail(x.email)), other = mine(inv) || mine(ship) || mine(leads);
    const name = last?.contactName || (last ? "" : onFile ? onFile.name : other?.contactName || contacts[0]?.name) || "";
    return { ...c, contactName: name, contactEmail: theirEmail(last?.contactEmail) || theirEmail(onFile?.email) || theirEmail(other?.contactEmail) || "" };
  });
}

/** Keep what sales typed on the customer, so it fills in everywhere next time. Adds and fills blanks only; never changes what's there. */
async function keepContact(prisma: any, companyId: string, name: string | null, email: string | null) {
  if (!name) return;
  try {
    const on: any[] = await prisma.contact.findMany({ where: { companyId } });
    const mail = theirEmail(email), same = (x: any) => String(x.name || "").trim().toLowerCase() === name.toLowerCase();
    if (mail && on.some((x) => String(x.email || "").trim().toLowerCase() === mail)) return;
    const blank = on.find((x) => same(x) && !x.email);
    if (blank) { if (mail) await prisma.contact.update({ where: { id: blank.id }, data: { email: mail } }); return; }
    if (!mail && on.some(same)) return;
    await prisma.contact.create({ data: { companyId, name, email: mail, isPrimary: !on.some((x) => x.isPrimary) } });
  } catch (e) { console.error("CDI contact save failed", e); }
}

export async function GET(req: NextRequest) {
  const c = await ctx(); if ("error" in c) return c.error;
  const { prisma, session, owner } = c;
  const sp = req.nextUrl.searchParams;

  // Customer search: every customer in Godzilla, including ones assigned to another rep.
  const cq = (sp.get("customers") || "").trim();
  if (cq) {
    const found = await prisma.company.findMany({
      where: { isActive: true, isTest: false, type: { not: "internal" }, name: { contains: cq, mode: "insensitive" } }, orderBy: { name: "asc" }, take: 12,
      select: { id: true, name: true, address: true, city: true, state: true, zip: true, contacts: { orderBy: { isPrimary: "desc" }, select: { name: true, email: true } } },
    });
    return NextResponse.json({ customers: await withContact(prisma, found) });
  }
  const id = sp.get("id");
  if (id) {
    const o = await prisma.cdiOrder.findUnique({ where: { id } });
    return o ? NextResponse.json({ order: { ...(owner ? o : salesOrder(o)), tax: flTax(o.subtotal, o.taxExempt) } }) : bad("Not found", 404);
  }

  const [items, orders, people] = await Promise.all([
    prisma.cdiItem.findMany({ orderBy: { sort: "asc" } }),
    prisma.cdiOrder.findMany({ orderBy: { createdAt: "desc" }, take: 500 }),
    prisma.user.findMany({ where: { email: { in: CDI_PEOPLE, mode: "insensitive" }, isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const invIds = orders.map((o: any) => o.invoiceId).filter(Boolean), shipIds = orders.map((o: any) => o.shipmentId).filter(Boolean);
  const [invs, ships] = await Promise.all([
    invIds.length ? prisma.invoice.findMany({ where: { id: { in: invIds } }, select: { id: true, invoiceNumber: true, status: true, total: true, paidAmount: true, depositPaid: true, sentAt: true } }) : [],
    shipIds.length ? prisma.shipment.findMany({ where: { id: { in: shipIds } }, select: { id: true, shipmentNumber: true, status: true, carrier: true, trackingNumber: true, shipDate: true } }) : [],
  ]);
  const out = [];
  for (const o of orders) {
    const inv = invs.find((i: any) => i.id === o.invoiceId) || null, ship = ships.find((s: any) => s.id === o.shipmentId) || null;
    // Shayla shipped it: the order follows.
    if (o.status === "transit" && ship && OUT.includes(ship.status)) {
      o.status = "shipped"; o.shippedAt = ship.shipDate || new Date(); o.carrier = ship.carrier; o.tracking = ship.trackingNumber;
      await prisma.cdiOrder.update({ where: { id: o.id }, data: { status: "shipped", shippedAt: o.shippedAt, carrier: o.carrier, tracking: o.tracking } });
    }
    out.push({ ...o, paid: isPaid(o, inv), invoice: inv ? { number: inv.invoiceNumber, status: inv.status, total: inv.total, paid: inv.paidAmount || 0, sent: !!inv.sentAt } : null, shipment: ship ? { number: ship.shipmentNumber, out: OUT.includes(ship.status) } : null });
  }
  return NextResponse.json({ items: owner ? items : items.map(salesItem), orders: owner ? out : out.map(salesOrder), people, me: { id: session.id, name: session.name, email: session.email }, owner });
}

export async function POST(req: NextRequest) {
  const c = await ctx(); if ("error" in c) return c.error;
  const { prisma, session, owner } = c;
  const b = await req.json().catch(() => ({}));
  const action = String(b.action || "");

  // Which SKUs sales can quote: Benjy and Nitay only.
  if (action === "ready") {
    if (!owner) return bad("Only Benjy or Nitay can mark prices ready", 403);
    const skus = Array.isArray(b.skus) ? b.skus.map(String).slice(0, 500) : [];
    const items = await prisma.cdiItem.findMany({ where: { sku: { in: skus } } });
    const ok = items.filter((i: any) => !b.ready || Object.values(i.prices || {}).some((r: any) => Object.keys(r || {}).length)).map((i: any) => i.id);
    await prisma.cdiItem.updateMany({ where: { id: { in: ok } }, data: { ready: !!b.ready, updatedBy: session.name } });
    return NextResponse.json({ ok: true, count: ok.length });
  }

  if (action === "save") {
    const old = b.id ? await prisma.cdiOrder.findUnique({ where: { id: String(b.id) } }) : null;
    if (b.id && !old) return bad("Estimate not found", 404);
    if (old && !["draft", "sent"].includes(old.status)) return bad("This one is already an order, so it can't be edited.");
    const co = await prisma.company.findUnique({ where: { id: String(b.companyId || "") }, select: { id: true, name: true, isActive: true } });
    if (!co) return bad("Pick the customer from the list");
    if (!co.isActive) return bad(`${co.name} is archived in Customers.`);
    // Owner-only settings: anyone else keeps what's there.
    const pct = owner && b.markupPct !== undefined ? Number(b.markupPct) : old?.markupPct ?? CDI_MARKUP;
    if (!(pct >= 0 && pct <= 500)) return bad("The markup should be a percent, like 20");
    const payTerms = owner && b.payTerms ? (b.payTerms === "deposit50" ? "deposit50" : "full") : old?.payTerms ?? "full";
    const raw = Array.isArray(b.lines) ? b.lines.slice(0, 60) : [];
    const items: any[] = await prisma.cdiItem.findMany({ where: { sku: { in: raw.map((l: any) => String(l?.sku || "")) } } });
    const lines: CdiLine[] = [];
    for (const l of raw) {
      const it = items.find((i) => i.sku === String(l?.sku || ""));
      if (!it) return bad("Pick an item on every line");
      if (!it.ready) return bad(`${it.sku} isn't ready to quote yet`);
      const p = priceLine(it, l.run === "plain" ? "plain" : ("printed" as Run), Number(l.qty), pct);
      if ("error" in p) return bad(p.error);
      lines.push(p);
    }
    if (!lines.length) return bad("Add at least one item");
    const t = totals(lines);
    if (t.subtotal < CDI_MIN_SALE && !owner) return bad(`The minimum sale is ${money(CDI_MIN_SALE)}. This one is ${money(t.subtotal)}.`);
    const delivery = Number(String(b.delivery ?? 0).replace(/[$,\s]/g, "") || 0);
    if (!(delivery >= 0)) return bad("Delivery should be a dollar amount");
    const email = text(b.contactEmail, 200)?.toLowerCase() || null;
    if (email && !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email)) return bad("Check the customer's email address");
    let rep: any = null;
    if (b.repId) { rep = await prisma.user.findFirst({ where: { id: String(b.repId), email: { in: CDI_PEOPLE, mode: "insensitive" } }, select: { id: true, name: true } }); if (!rep) return bad("Pick the salesperson from the list"); }
    const data = {
      companyId: co.id, customerName: co.name, contactName: text(b.contactName, 120), contactEmail: email, lines, markupPct: pct, payTerms, taxExempt: !!b.taxExempt, delivery: round2(delivery), ...t,
      shipVia: b.shipVia === "direct" ? "direct" : "cd", shipTo: text(b.shipTo, 500), poNumber: text(b.poNumber, 60), note: text(b.note, 1000), repId: rep?.id || null, repName: rep?.name || null,
      status: "draft", expiresAt: new Date(Date.now() + CDI_EXPIRE_DAYS * 86400e3),
    };
    if (old) {
      const n = await prisma.cdiOrder.updateMany({ where: { id: old.id, status: { in: ["draft", "sent"] } }, data });
      if (!n.count) return bad("This one just became an order. Reload the page.", 409);
      await keepContact(prisma, co.id, data.contactName, email);
      return NextResponse.json({ ok: true, id: old.id });
    }
    for (let i = 0; i < 5; i++) {
      const last = await prisma.cdiOrder.findMany({ select: { number: true } });
      const n = Math.max(1000, ...last.map((x: any) => parseInt(String(x.number).replace(/\D/g, ""), 10) || 0)) + 1 + i;
      try { const o = await prisma.cdiOrder.create({ data: { ...data, number: `CDI-${n}`, createdBy: session.name } }); await keepContact(prisma, co.id, data.contactName, email); return NextResponse.json({ ok: true, id: o.id }); }
      catch (e: any) { if (e?.code !== "P2002") throw e; }
    }
    return bad("Could not save. Try again.", 500);
  }

  const o = await prisma.cdiOrder.findUnique({ where: { id: String(b.id || "") } });
  if (!o) return bad("Not found", 404);
  const inv = o.invoiceId ? await prisma.invoice.findUnique({ where: { id: o.invoiceId } }) : null;
  const lines = o.lines as CdiLine[];
  const set = async (from: string[], data: any) => (await prisma.cdiOrder.updateMany({ where: { id: o.id, status: { in: from } }, data })).count === 1;
  const moved = () => bad("This changed since you opened it. Reload the page.", 409);

  /** Same prices as when it was written, still ready, and not past its date. */
  const stillGood = async (): Promise<string | null> => {
    if (o.expiresAt && new Date(o.expiresAt) < new Date()) return "This estimate is more than 30 days old. Open it and save it again to refresh the prices.";
    const items: any[] = await prisma.cdiItem.findMany({ where: { sku: { in: lines.map((l) => l.sku) } } });
    for (const l of lines) {
      const it = items.find((i) => i.sku === l.sku);
      if (!it || !it.ready) return `${l.sku} isn't ready to quote any more. Open the estimate and change that line.`;
      const p = priceLine(it, l.run, l.qty, o.markupPct);
      if ("error" in p || p.unit !== l.unit) return `The price of ${l.sku} changed. Open the estimate and save it again.`;
    }
    return null;
  };

  if (action === "send") {
    if (!["draft", "sent"].includes(o.status)) return bad("This one is already an order.");
    const stale = await stillGood(); if (stale) return bad(stale);
    const to = text(b.to, 200)?.toLowerCase() || "";
    if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to)) return bad("Type one email address to send it to");
    const { sendEmail } = await import("@/lib/email/graph-client");
    const r = await sendEmail({ from: session.email, to, subject: `C&D Industries estimate ${o.number} | ${o.customerName}`, body: estimateEmail(o, String(b.message || ""), session.name) });
    if (!r.success) return bad(r.error || "The email didn't go out", 502);
    await set(["draft", "sent"], { status: "sent", sentAt: new Date(), sentTo: to, contactEmail: o.contactEmail || to });
    return NextResponse.json({ ok: true });
  }
  if (action === "lost") return (await set(["draft", "sent"], { status: "lost" })) ? NextResponse.json({ ok: true }) : moved();
  if (action === "reopen") return (await set(["lost"], { status: "draft" })) ? NextResponse.json({ ok: true }) : moved();

  // Customer said yes: draft invoice in Denise's list. She reviews and sends it.
  if (action === "won") {
    if (!["draft", "sent"].includes(o.status)) return bad("This one is already an order.");
    const stale = await stillGood(); if (stale) return bad(stale);
    if (!(await set(["draft", "sent"], { status: "won", wonAt: new Date() }))) return moved(); // claimed first, so two clicks can't make two invoices
    try {
      const tax = floridaTax(o.subtotal, o.taxExempt), total = round2(o.subtotal + tax + o.delivery), half = o.payTerms === "deposit50";
      const invLines = lines.map((l) => ({ qty: l.qty, description: lineText(l), amount: l.amount }));
      const commission = o.repId ? round2(o.subtotal * CDI_COMMISSION_PCT / 100) : 0;
      const made = await prisma.invoice.create({ data: {
        invoiceNumber: await nextInvoiceNumber(prisma), status: "draft", kind: half ? "prebill" : "final", department: "C&D Industries",
        customerName: o.customerName, companyId: o.companyId, contactEmail: o.contactEmail, poNumber: o.poNumber,
        description: `C&D Industries order ${o.number}. ${half ? "50% due before we order." : "Payment in full is due before we order."}`, lines: invLines,
        subtotal: o.subtotal, taxRate: o.taxExempt ? 0 : 7, taxAmount: tax, shipping: o.delivery, total,
        depositPercent: half ? 50 : 0, depositAmount: half ? round2(total / 2) : 0, dueDate: new Date(Date.now() + 7 * 86400e3), payToken: newPayToken(),
        salesRepId: o.repId, salesRepName: o.repName, ...(commission ? { commissionPct: CDI_COMMISSION_PCT, commissionAmount: commission, commissionStatus: "pending" } : {}),
        createdBy: session.id, notes: `C&D Industries order ${o.number}, entered by ${session.name}. ${half ? "50% down" : "Paid in full up front"}: nothing is ordered until the payment is recorded.`,
      } });
      await prisma.cdiOrder.update({ where: { id: o.id }, data: { invoiceId: made.id } });
      return NextResponse.json({ ok: true, invoiceNumber: made.invoiceNumber });
    } catch (e) {
      console.error("CDI invoice failed", e);
      await prisma.cdiOrder.update({ where: { id: o.id }, data: { status: o.status, wonAt: null } });
      return bad("Could not make the invoice. Nothing changed, please try again.", 500);
    }
  }
  // Back to an estimate, only while the invoice hasn't gone out or been paid.
  if (action === "undo") {
    if (inv && !["draft", "cancelled"].includes(inv.status)) return bad(`Invoice ${inv.invoiceNumber} already went out. Ask Denise to cancel it first.`);
    if (!(await set(["won"], { status: "draft", wonAt: null, invoiceId: null }))) return moved();
    if (inv && inv.status === "draft") await prisma.invoice.update({ where: { id: inv.id }, data: { status: "cancelled", commissionStatus: "none", notes: `${inv.notes || ""}\nCancelled: ${o.number} went back to an estimate (${session.name})` } });
    return NextResponse.json({ ok: true });
  }
  if (action === "ordered") {
    if (!isPaid(o, inv)) return bad(o.payTerms === "deposit50" ? "Locked until Denise records the 50% deposit." : "Locked until Denise records payment in full.");
    return (await set(["won"], { status: "ordered", orderedAt: new Date(), eta: day(b.eta) })) ? NextResponse.json({ ok: true }) : moved();
  }
  if (action === "eta") return (await set(["ordered", "transit"], { eta: day(b.eta) })) ? NextResponse.json({ ok: true }) : moved();
  if (action === "route") return (await set(["won", "ordered"], { shipVia: b.shipVia === "direct" ? "direct" : "cd", ...(b.shipTo !== undefined ? { shipTo: text(b.shipTo, 500) } : {}) })) ? NextResponse.json({ ok: true }) : moved();
  if (action === "transit") {
    if (!(await set(["ordered"], { status: "transit" }))) return moved();
    if (o.shipVia === "cd") {
      // Coming through the building: it goes on Shayla's list, on hold until it lands. No prices.
      try {
        const last = await prisma.shipment.findFirst({ where: { shipmentNumber: { startsWith: "SHP-" } }, orderBy: { shipmentNumber: "desc" }, select: { shipmentNumber: true } });
        const n = last ? parseInt(String(last.shipmentNumber).replace(/\D/g, ""), 10) : 999;
        const s = await prisma.shipment.create({ data: {
          shipmentNumber: `SHP-${String((Number.isFinite(n) ? n : 999) + 1).padStart(4, "0")}`, companyId: o.companyId, customerName: o.customerName, jobNumber: o.number, invoiceId: o.invoiceId, invoiceNumber: inv?.invoiceNumber || null,
          poNumber: o.poNumber, contactName: o.contactName, contactEmail: o.contactEmail, shipTo: o.shipTo, status: "PREPARING", kind: "job", shipGroup: "hold", createdBy: session.name,
          notes: `C&D Industries order. Coming from our supplier, hold until it arrives${o.eta ? ` (expected ${new Date(o.eta).toLocaleDateString("en-US", { month: "numeric", day: "numeric", timeZone: "UTC" })})` : ""}.`,
          items: { create: lines.map((l) => ({ description: `${l.name}${l.spec ? `, ${l.spec}` : ""}, ${RUN_LABEL[l.run].toLowerCase()} (${l.sku})`.slice(0, 200), quantity: l.qty })) },
        } });
        await prisma.cdiOrder.update({ where: { id: o.id }, data: { shipmentId: s.id } });
      } catch (e) {
        console.error("CDI shipment failed", e);
        await prisma.cdiOrder.update({ where: { id: o.id }, data: { status: "ordered" } });
        return bad("Could not add it to Shipping. Nothing changed, please try again.", 500);
      }
    }
    return NextResponse.json({ ok: true });
  }
  if (action === "shipped") {
    if (o.shipVia === "cd" && o.shipmentId && (await prisma.shipment.findUnique({ where: { id: o.shipmentId }, select: { id: true } }))) return bad("Shayla ships this one. It moves here by itself when she does.");
    return (await set(["transit"], { status: "shipped", shippedAt: new Date(), carrier: text(b.carrier, 60), tracking: text(b.tracking, 200) })) ? NextResponse.json({ ok: true }) : moved();
  }
  return bad("Unknown action");
}

function estimateEmail(o: any, message: string, sender: string) {
  const lines = o.lines as CdiLine[], tax = flTax(o.subtotal, o.taxExempt);
  const td = "padding:8px 10px;border-bottom:1px solid #e5e5e5;", r = `${td}text-align:right;white-space:nowrap;`;
  const row = (k: string, v: string, b = false) => `<tr><td colspan="3" style="${r}${b ? "font-weight:bold;" : "color:#555;"}">${k}</td><td style="${r}${b ? "font-weight:bold;" : ""}">${v}</td></tr>`;
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#1a1a1a;max-width:640px;">
${message.trim().split(/\n{2,}/).map((p) => `<p>${esc(p.trim()).replace(/\n/g, "<br>")}</p>`).join("")}
<div style="margin:20px 0 8px;"><img src="${BASE_URL}/cd-logo.png" alt="C&amp;D Printing and Packaging" width="130" style="display:block;border:0;" /></div>
<p style="margin:0 0 8px;"><b>C&amp;D Industries estimate ${o.number}</b><br>For ${esc(o.customerName)}<br>Good through ${new Date(o.expiresAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" })}</p>
<table style="width:100%;border-collapse:collapse;font-size:14px;"><tr style="background:#f5f5f5;"><th style="${td}text-align:left;">Item</th><th style="${r}">Quantity</th><th style="${r}">Price each</th><th style="${r}">Amount</th></tr>
${lines.map((l) => `<tr><td style="${td}">${esc(l.name)}${l.spec ? `, ${esc(l.spec)}` : ""}<br><span style="color:#666;font-size:12px;">${l.sku} · ${RUN_LABEL[l.run]}</span></td><td style="${r}">${l.qty.toLocaleString("en-US")}</td><td style="${r}">${unitMoney(l.unit)}</td><td style="${r}">${money(l.amount)}</td></tr>`).join("")}
${row("Subtotal", money(o.subtotal))}${o.delivery > 0 ? row("Delivery", money(o.delivery)) : ""}${row(o.taxExempt ? "Sales tax (exempt)" : "Sales tax", money(tax))}${row("Total", money(round2(o.subtotal + o.delivery + tax)), true)}</table>
${o.note ? `<p>${esc(o.note).replace(/\n/g, "<br>")}</p>` : ""}
<p>${o.payTerms === "deposit50" ? "A 50% deposit is due before we place the order." : "Payment in full is due before we place the order."}</p>
<p>To go ahead, just reply to this email.</p>
<p>${esc(sender)}<br>C&amp;D Industries<br>12150 28th Street North, St. Petersburg, FL 33716<br>727-572-9999</p></div>`;
}
