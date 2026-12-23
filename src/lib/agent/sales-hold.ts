// Sales review hold (Benjy 12/13/26). A website lead gets a short "we got your
// request" email from Jessica right away, then waits 4 work hours (Mon-Fri,
// 8 AM - 5 PM Eastern) so Albert, Simon, Benjy or Nitay can take it first.
// Taken → it's theirs and Jessica stays out. Nobody acts → Jessica starts the
// normal flow (questions, Mary, or FlexPack for pouches) when the time is up.
import { agentCustomerSend, agentSend, agentEnabled, OWNERS, wrap, firstName, logLine, newToken } from "@/lib/agent/agent";
import { leadAgentName } from "@/lib/agent/identity";
import { isFlexFamily, flexLeadTime } from "@/lib/agent/flex-review";

export const SALES_HOLD = "sales_hold";
export const HOLD_WORK_HOURS = 4;
export const REPLIED_IN_HOLD = "Customer replied during sales review";
const BASE = "https://packaging.cndprinting.com";

/** Who can take a lead from the hold, as the Leads tab owner names. */
export const CLAIMERS: { key: string; owner: string; label: string }[] = [
  { key: "albert", owner: "Albert", label: "Albert" },
  { key: "shimmie", owner: "Shimmie", label: "Simon" },
  { key: "benjy", owner: "Benjy", label: "Benjy" },
  { key: "nitay", owner: "Nitay", label: "Nitay" },
];

export const salesHoldOn = () => process.env.SALES_HOLD !== "off";

/** What Jessica does when the hold ends: the same choice intake used to make on the spot. */
export type HoldPlan = { productName?: string | null; corrugated?: boolean; blockers?: string[]; artworkMissing?: boolean };

const ET = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" });
function etParts(d: Date) {
  const p = Object.fromEntries(ET.formatToParts(d).map((x) => [x.type, x.value]));
  return { wd: p.weekday as string, min: Number(p.hour) * 60 + Number(p.minute) };
}
const isWorkMinute = (d: Date) => {
  const { wd, min } = etParts(d);
  return wd !== "Sat" && wd !== "Sun" && min >= 8 * 60 && min < 17 * 60;
};

/** `from` plus N work hours (Mon-Fri 8-5 ET). A lead at 4 PM Friday → 11 AM Monday. */
export function addWorkHours(from: Date, hours = HOLD_WORK_HOURS): Date {
  let left = Math.round(hours * 60);
  const t = new Date(Math.floor(from.getTime() / 60000) * 60000);
  for (let i = 0; left > 0 && i < 60 * 24 * 14; i++) {
    if (isWorkMinute(t)) left--;
    t.setTime(t.getTime() + 60000);
  }
  return t;
}

/** "2:30 PM today", "11:00 AM Monday" (Eastern). */
export function whenText(d: Date, now = new Date()): string {
  const time = d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
  const day = (x: Date) => x.toLocaleDateString("en-US", { timeZone: "America/New_York" });
  if (day(d) === day(now)) return `${time} today`;
  if (day(d) === day(new Date(now.getTime() + 86400000))) return `${time} tomorrow`;
  return `${time} ${d.toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long" })}`;
}

const esc = (s: string) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The customer's "we got your request" email. Plain and short; the team is copied as on every customer email. */
export function receiptBody(lead: any): string {
  const raw = String(lead.productName || lead.productCategory || "").trim();
  const what = /^(other|unknown|n\/?a|none|tbd|general|misc.*|web inquiry)?$/i.test(raw) ? "" : raw;
  const parts = [
    `<p>Hi ${esc(firstName(lead.contactName))},</p>`,
    `<p>Thank you for reaching out to C&amp;D Printing &amp; Packaging. We received your request${what ? ` for ${esc(String(what).toLowerCase())}` : ""} and will be in touch shortly.</p>`,
  ];
  if (isFlexFamily(lead)) parts.push(`<p>${esc(flexLeadTime())}</p>`);
  parts.push(`<p>Best regards,<br>${esc(leadAgentName(lead))}</p>`);
  return wrap(parts.join(""));
}

/** Link to the take-it page (token-gated, like Mary's links). */
export const holdLink = (lead: any) => `${BASE}/api/agent/hold?id=${encodeURIComponent(lead.id)}&token=${encodeURIComponent(lead.agentToken)}`;

/** Put a new website lead on hold: receipt to the customer, clock set, plan saved. */
export async function startSalesHold(prisma: any, lead: any, plan: HoldPlan, now = new Date()): Promise<{ until: Date; token: string; receipt: boolean }> {
  const until = addWorkHours(now);
  const token = lead.agentToken || newToken();
  let receipt = false;
  let log = logLine(lead.agentLog, `Sales review: Jessica waits until ${whenText(until, now)} ET`);
  if (lead.contactEmail && agentEnabled()) {
    try {
      await agentCustomerSend(prisma, lead, { body: receiptBody({ ...lead, productName: plan.productName }) });
      receipt = true;
      log = logLine(log, "Sent the customer a receipt email");
    } catch (e) {
      console.error("[sales hold] receipt failed", lead.id, e);
      log = logLine(log, "Receipt email to the customer did NOT send");
    }
  }
  await prisma.lead.update({ where: { id: lead.id }, data: {
    agentStatus: SALES_HOLD, agentNextAt: until, agentToken: token, stage: "Sales review",
    salesHoldPlan: JSON.stringify(plan), agentLog: log,
  } });
  return { until, token, receipt };
}

/** Run the flow intake used to run straight away. */
export async function runPlan(prisma: any, lead: any, plan: HoldPlan): Promise<void> {
  const { kickoffAgent, askCustomer, requestArtwork, suggestFoldingCarton } = await import("@/lib/agent/agent");
  const named = { ...lead, productName: plan.productName || lead.productCategory };
  const blockers = plan.blockers || [];
  const ARTWORK_ASK = "Your print-ready artwork (or a rough proof/mockup) so we can confirm the look and exact details";
  if (plan.corrugated && lead.contactEmail) {
    await suggestFoldingCarton(prisma, named);
  } else if (blockers.length && lead.contactEmail) {
    await askCustomer(prisma, named, plan.artworkMissing ? [...blockers, ARTWORK_ASK] : blockers);
  } else {
    await kickoffAgent(prisma, named);
    if (plan.artworkMissing && lead.contactEmail) await requestArtwork(prisma, named);
  }
}

const parsePlan = (s?: string | null): HoldPlan => { try { return JSON.parse(s || "{}"); } catch { return {}; } };

/**
 * End the hold and let Jessica start. Atomic: only the call that flips the
 * status off sales_hold runs the plan, so the cron and a button click can't both start her.
 */
export async function releaseHold(prisma: any, leadId: string, why: string): Promise<boolean> {
  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead || lead.agentStatus !== SALES_HOLD) return false;
  const r = await prisma.lead.updateMany({ where: { id: leadId, agentStatus: SALES_HOLD }, data: {
    agentStatus: null, agentNextAt: null, stage: "New", salesHoldPlan: null, agentLog: logLine(lead.agentLog, why),
  } });
  if (!r.count) return false;
  const fresh = await prisma.lead.findUnique({ where: { id: leadId } });
  try { await runPlan(prisma, fresh, parsePlan(lead.salesHoldPlan)); }
  catch (e) { console.error("[sales hold] Jessica start failed", leadId, e); }
  return true;
}

/** A person takes the lead: it's theirs, Jessica never contacts the customer, Mary or Nitay about it. */
export async function claimHold(prisma: any, leadId: string, owner: string): Promise<boolean> {
  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead || lead.agentStatus !== SALES_HOLD) return false;
  const r = await prisma.lead.updateMany({ where: { id: leadId, agentStatus: SALES_HOLD }, data: {
    agentStatus: "owner_handling", ownerName: owner, agentHold: true, agentNextAt: null, salesHoldPlan: null,
    stage: `${owner} is handling it`, agentLog: logLine(lead.agentLog, `${owner} took it during sales review; Jessica stood down`),
  } });
  return !!r.count;
}

/** Statuses where Jessica is mid-conversation with the customer, Mary or Nitay. */
export const JESSICA_LIVE = ["awaiting_mary", "flex_review", "decline_pending", "quote_received", "awaiting_customer_info", "info_nudge_1", "sent", "followup_1", "followup_2", "followup_3", "mailercity_qualifying", "awaiting_customer_file"];

/** Leads tab: who the logged-in person is, as a CLAIMERS key. */
export const claimerForEmail = (email?: string | null) =>
  ({ "awaxman@cndprinting.com": "albert", "sjacoby@cndprinting.com": "shimmie", "bwaxman@cndprinting.com": "benjy", "nlaor@cndprinting.com": "nitay" } as Record<string, string>)[String(email || "").toLowerCase()] || "";

/**
 * "Price it on FlexPack and email me": takes the lead for that person (if it's still in review),
 * then emails them the price. Also works after they took it. Returns "" when sent, or a problem.
 */
export async function priceForClaimer(prisma: any, leadId: string, key: string): Promise<string> {
  const c = CLAIMERS.find((x) => x.key === key);
  if (!c) return "Pick a name from the list.";
  let lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead) return "Lead not found.";
  if (lead.agentStatus === SALES_HOLD) {
    if (!(await claimHold(prisma, leadId, c.owner))) return "Someone already took this lead or Jessica already started.";
    lead = await prisma.lead.findUnique({ where: { id: leadId } });
  } else if (JESSICA_LIVE.includes(lead.agentStatus || "")) {
    return "Jessica is already working this lead, so I didn't price it separately. To take it over, set yourself as owner on the Leads tab, then price it.";
  }
  const { priceForRep } = await import("@/lib/agent/flex-quote");
  return priceForRep(prisma, lead, c.owner);
}

/** Every 5 minutes (agent-inbox cron): start Jessica on holds whose time is up. */
export async function releaseDueHolds(prisma: any, now = new Date()): Promise<number> {
  const due = await prisma.lead.findMany({ where: { agentStatus: SALES_HOLD, agentNextAt: { lte: now } }, take: 50 });
  let n = 0;
  for (const l of due) {
    // The customer wrote back during the review. Jessica's questions were decided
    // before that reply, so she could ask for something they already sent: a person decides.
    if ((l.agentLog || "").includes(REPLIED_IN_HOLD)) {
      const r = await prisma.lead.updateMany({ where: { id: l.id, agentStatus: SALES_HOLD, agentNextAt: { not: null } }, data: { agentNextAt: null, agentLog: logLine(l.agentLog, "Review time up, customer had replied: owners asked to decide") } });
      if (r.count) {
        try {
          await agentSend({ to: OWNERS, subject: `Customer replied during sales review: ${l.companyName}`, body: wrap(`<p><strong>${esc(l.companyName)}</strong> wrote back during the 4-hour review (you were copied on it). I have <strong>not</strong> started on this lead, so I don't ask them for something they already sent.</p><p><a href="${holdLink(l)}">Take it or let Jessica start now</a></p>`) });
        } catch (e) { console.error("[sales hold] replied notice failed", l.id, e); }
      }
      continue;
    }
    if (await releaseHold(prisma, l.id, "Sales review ended with no one taking it; Jessica started")) n++;
  }
  return n;
}

/** Lines for the owners' "New lead" notice: when Jessica starts, and the take-it link. */
export function holdNoticeHtml(lead: any, until: Date, receipt: boolean): string {
  return `<p><strong>Sales review:</strong> ${receipt ? "Jessica sent the customer a short receipt email and nothing else. " : ""}`
    + `She starts on this lead at <strong>${esc(whenText(until))} ET</strong> unless someone takes it first.</p>`
    + `<p><a href="${holdLink(lead)}" style="display:inline-block;background:#27AAE1;color:#fff;text-decoration:none;padding:8px 16px;border-radius:6px;font-weight:bold;">${isFlexFamily(lead) ? "Take it, price it on FlexPack, or let Jessica start" : "Take it or let Jessica start now"}</a></p>`;
}

