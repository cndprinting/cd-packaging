import { NextRequest, NextResponse } from "next/server";

// Sales review take-it page (Benjy 12/13/26). The "New lead" email links here
// with the lead's token. GET only SHOWS the choices; the action needs a button
// press (POST), so Outlook's link scanner opening the link can't take a lead or
// start Jessica by itself.

// Pricing reads the request with the AI first; give it room.
export const maxDuration = 60;

const esc = (s: string) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function html(title: string, inner: string, status = 200) {
  return new NextResponse(
    `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>` +
    `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:10vh auto;padding:0 24px;text-align:center;color:#1a1a1a;">` +
    `<h1 style="font-size:20px;margin:16px 0 8px;">${esc(title)}</h1>${inner}` +
    `<p style="margin-top:28px;"><a href="https://packaging.cndprinting.com/dashboard/pipeline" style="color:#27AAE1;font-size:14px;">Open the Leads tab &rarr;</a></p></div>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

async function load(id: string | null, token: string | null) {
  if (!id || !token) return null;
  const prisma = (await import("@/lib/prisma")).default;
  if (!prisma) return null;
  const lead = await prisma.lead.findUnique({ where: { id } });
  if (!lead || !lead.agentToken || lead.agentToken !== token) return null;
  return { prisma, lead };
}

const btn = (name: string, value: string, label: string, color: string) =>
  `<button name="${name}" value="${value}" style="display:block;width:100%;margin:8px 0;padding:12px;border:0;border-radius:6px;background:${color};color:#fff;font-size:15px;font-weight:bold;cursor:pointer;">${label}</button>`;

export async function GET(req: NextRequest) {
  const q = new URL(req.url).searchParams;
  const r = await load(q.get("id"), q.get("token"));
  if (!r) return html("Link not valid", `<p style="color:#666;">This link is not valid. Open the lead from the Leads tab instead.</p>`, 403);
  const { lead } = r;
  const { SALES_HOLD, CLAIMERS, whenText } = await import("@/lib/agent/sales-hold");
  const { isFlexFamily } = await import("@/lib/agent/flex-review");
  const flex = isFlexFamily(lead);
  const hidden = `<input type="hidden" name="id" value="${esc(lead.id)}"><input type="hidden" name="token" value="${esc(lead.agentToken || "")}">`;
  const ownerKey = CLAIMERS.find((c) => c.owner === lead.ownerName)?.key || "";
  // Pouches, labels, bags: price on FlexPack and email it to the person, nothing to the customer.
  const priceForm = flex ? `<form method="post" style="margin-top:20px;padding:14px;border:1px solid #ddd;border-radius:8px;">${hidden}` +
    `<p style="font-size:14px;margin:0 0 8px;"><strong>Flexible packaging:</strong> price it on FlexPack and email it to you. Nothing goes to the customer.</p>` +
    `<select name="price" style="width:100%;padding:10px;font-size:15px;border:1px solid #ccc;border-radius:6px;">` +
    CLAIMERS.map((c) => `<option value="${c.key}"${c.key === ownerKey ? " selected" : ""}>${c.label}</option>`).join("") + `</select>` +
    btn("go", "1", "Price it on FlexPack and email me", "#1a7f37") + `</form>` : "";
  if (lead.agentStatus === "owner_handling" && flex && lead.ownerName) {
    return html(lead.companyName, `<p style="color:#666;font-size:14px;">${esc(lead.ownerName)} has this lead. Jessica isn't working it.</p>${priceForm}`);
  }
  if (lead.agentStatus !== SALES_HOLD) {
    const who = lead.agentHold && lead.ownerName ? `${esc(lead.ownerName || "")} has it.` : "Jessica has already started on it.";
    return html(lead.companyName, `<p style="color:#666;font-size:14px;">This lead is no longer in sales review. ${who}</p>`);
  }
  const when = lead.agentNextAt ? `Jessica starts at <strong>${esc(whenText(new Date(lead.agentNextAt)))} ET</strong> if no one takes it.` : "Jessica is waiting for someone to decide.";
  const form = priceForm + `<form method="post" style="margin-top:20px;">` + hidden +
    `<p style="font-size:13px;color:#666;margin:0 0 4px;">${flex ? "Or just take it" : "Who is taking it?"}</p>` +
    CLAIMERS.map((c) => btn("take", c.key, `${c.label} takes it`, "#27AAE1")).join("") +
    `<p style="font-size:13px;color:#666;margin:18px 0 4px;">Or</p>` +
    btn("start", "1", "Let Jessica start now", "#555") + `</form>`;
  return html(lead.companyName, `<p style="color:#444;font-size:14px;line-height:1.6;">${esc([lead.contactName, lead.contactEmail].filter(Boolean).join(" · "))}</p><p style="color:#444;font-size:14px;">${when}</p>${form}`);
}

export async function POST(req: NextRequest) {
  const f = await req.formData().catch(() => null);
  const r = await load(String(f?.get("id") || ""), String(f?.get("token") || ""));
  if (!r) return html("Link not valid", `<p style="color:#666;">This link is not valid.</p>`, 403);
  const { prisma, lead } = r;
  const { CLAIMERS, claimHold, releaseHold } = await import("@/lib/agent/sales-hold");
  const price = String(f?.get("price") || "");
  if (price) {
    const { priceForClaimer } = await import("@/lib/agent/sales-hold");
    const who = CLAIMERS.find((x) => x.key === price);
    const problem = await priceForClaimer(prisma, lead.id, price);
    return problem
      ? html("Not priced", `<p style="color:#666;font-size:14px;">${esc(problem)}</p>`)
      : html(`Check your email, ${who?.label || ""}`, `<p style="color:#666;font-size:14px;line-height:1.6;">The FlexPack price for ${esc(lead.companyName)} is on its way to your inbox, with a quote ready to send. The lead is yours. Nothing went to the customer, and Jessica stays out.</p>`);
  }
  const take = String(f?.get("take") || "");
  if (take) {
    const c = CLAIMERS.find((x) => x.key === take);
    if (!c) return html("Not a choice", `<p>Pick a name from the list.</p>`, 400);
    const ok = await claimHold(prisma, lead.id, c.owner);
    return ok
      ? html(`${c.label} has ${lead.companyName}`, `<p style="color:#666;font-size:14px;line-height:1.6;">It's yours. Jessica won't contact the customer, Mary or Nitay about it. The customer only got the receipt email.</p>`)
      : html("Already decided", `<p style="color:#666;font-size:14px;">Someone already took this lead or Jessica already started.</p>`);
  }
  if (f?.get("start")) {
    const ok = await releaseHold(prisma, lead.id, "Sales review ended early: Let Jessica start now");
    return ok
      ? html("Jessica is starting", `<p style="color:#666;font-size:14px;">Jessica is working on ${esc(lead.companyName)} now, the same way she does any website lead.</p>`)
      : html("Already decided", `<p style="color:#666;font-size:14px;">Someone already took this lead or Jessica already started.</p>`);
  }
  return html("Nothing chosen", `<p>Go back and pick an option.</p>`, 400);
}
