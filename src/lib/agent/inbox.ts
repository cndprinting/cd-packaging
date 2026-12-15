import { getGraphClient } from "@/lib/email/graph-client";
import { agentSend, agentMarySend, agentCustomerSend, sendMaryUploads, holdDecline, sendDecline, keepQuoting, OWNERS, MARY, SHAYLA, onMaryQuote, kickoffMailerCity, onMailerCityReply, isAutoReply, isWeekendET, firstName, logLine } from "@/lib/agent/agent";
import { READ_MAILBOXES, leadAgentName, leadAgentFirst, BREVITY, AGENT_MAILBOX } from "@/lib/agent/identity";
import { handleNewJobEmail, isNewJobSubject } from "@/lib/estimate-intake";
import { getClaude } from "@/lib/agent/claude";
import { declineAnswer } from "@/lib/agent/decline";
import { NITAY, flexAnswer, lastReviewAt, isFlexFamily, flexLeadTime, flexTimingRule, withFlexNote } from "@/lib/agent/flex-review";
import { maryJustNeedsUpload } from "@/lib/agent/lead-files";
import { isTestSubmission } from "@/lib/agent/blocklist";

// Inbound reply handler (Benjy 6/26) — the second half of the lead↔agent
// conversation. Reads the agent mailbox, matches each unread message to the
// lead it's replying to, drafts a response with Claude, and routes it to the
// owners for one-click send. Needs Mail.ReadWrite (application) consent in
// Azure on top of the existing Mail.Send — until that's granted the read call
// throws and this no-ops.

const BASE = "https://packaging.cndprinting.com";

// Loose company match: Mary may title her quote "Mid-Pacific Flyer pricing"
// rather than the full lead name, so match on a distinctive word too.
// Entity suffixes AND generic commerce/quote words. The latter matter a LOT:
// Mary's quote subjects are literally "Pricing attached: X" / "Quotes 10K
// units", and a lead with a junk name like "Quote - 1,000 pieces" (from the old
// broken form parser) would otherwise match on the word "quote" or "pieces" and
// get a DIFFERENT customer's quote stapled to it (Benjy 8/13 — clientdesks got
// Skin Science Labs' pricing). None of these words identify a company.
// Words that DON'T identify a company: entity suffixes, generic quote/commerce
// words, AND industry words. That last group is why "CS Innovation Labs" got
// stapled onto "Meta Labs Pharmaceuticals" — both contain "labs" (Benjy 8/14).
// Matching on one shared common word is never enough.
const COMPANY_STOP = new Set([
  "club", "llc", "inc", "corp", "co", "the", "company", "ltd", "group", "and", "usa", "corporation", "incorporated",
  "quote", "quotes", "quoted", "pricing", "price", "prices", "priced", "estimate", "estimates",
  "piece", "pieces", "unit", "units", "quantity", "qty", "order", "orders", "job", "jobs",
  "print", "printing", "printed", "packaging", "package", "product", "products", "sample", "samples",
  "reprint", "proof", "proofs", "attached", "shipping", "included", "freight", "new", "your", "for", "with",
  // industry / generic descriptors — common across many company names
  "lab", "labs", "pharma", "pharmaceutical", "pharmaceuticals", "nutrition", "nutritionals",
  "nutraceutical", "nutraceuticals", "food", "foods", "beverage", "beverages", "solution", "solutions",
  "brand", "brands", "industries", "industry", "holdings", "enterprise", "enterprises", "international",
  "global", "systems", "technologies", "technology", "services", "service", "supply", "supplies",
  "wellness", "health", "healthcare", "beauty", "cosmetics", "organics", "organic", "naturals", "natural",
  "farms", "farm", "studio", "studios", "media", "cannabis", "canna", "manufacturing", "mfg", "distribution",
]);
// Match Mary/Shayla's reply to a lead by the company name in the subject.
// STRICT: require EVERY distinctive token of the lead name to appear in the
// subject (not just any one), so a single shared word like "labs" can never
// cross-link two different companies. A name with no distinctive tokens left
// (all generic, or junk like "quote - 1,000 pieces") never matches by subject —
// it can only match by conversation id, which is exact.
function companyMatches(name: string | null, subjectLc: string): boolean {
  if (!name) return false;
  const n = name.toLowerCase().trim();
  const tokens = n.split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !COMPANY_STOP.has(w) && !/^\d+$/.test(w));
  if (tokens.length === 0) return false; // nothing distinctive → don't guess
  if (n.length >= 6 && subjectLc.includes(n)) return true; // exact full-name hit
  return tokens.every((w) => subjectLc.includes(w));       // ALL distinctive tokens must be present
}

// Late replies after a hand-off (Benjy 11/19, Inquisitive + Anderson County sat
// unseen in Jessica's mailbox for weeks): forward the actual email to whoever
// owns the lead now, unless they're already on it.
async function ownerFor(prisma: any, ownerName: string | null | undefined): Promise<{ to: string[]; who: string }> {
  const n = String(ownerName || "").trim();
  if (n && !/^(jessica|tbd)$/i.test(n)) {
    const u = await prisma.user.findFirst({ where: { isActive: true, name: { startsWith: n.split(/\s+/)[0], mode: "insensitive" }, email: { endsWith: "@cndprinting.com" } }, select: { email: true, name: true } }).catch(() => null);
    if (u) return { to: [u.email], who: u.name };
  }
  return { to: OWNERS, who: "the owners" };
}
async function forwardToOwner(prisma: any, client: any, m: any, lead: any, why: string): Promise<string | null> {
  // Only fresh mail: turning this on must not dump weeks of old threads on anyone.
  if (new Date(m.receivedDateTime).getTime() < Date.now() - 2 * 24 * 3600 * 1000) return null;
  const { to, who } = await ownerFor(prisma, lead.ownerName);
  const on = [...(m.toRecipients || []), ...(m.ccRecipients || [])].map((r: any) => String(r?.emailAddress?.address || "").toLowerCase());
  const missing = to.filter((e) => !on.includes(e.toLowerCase()));
  if (!missing.length) return null;
  try {
    await client.api(`/users/${m._mb}/messages/${m.id}/forward`).post({ toRecipients: missing.map((a) => ({ emailAddress: { address: a } })), comment: `This came to Jessica's mailbox for ${lead.companyName}. ${why} Jessica is not handling it, so it's yours.` });
    return who;
  } catch (e) { console.error("[agent inbox] forward to owner failed", e); return null; }
}
const already = (lead: any, m: any) => !!lead?.agentLastMsgAt && new Date(m.receivedDateTime) <= new Date(lead.agentLastMsgAt);

export async function pollAgentInbox(prisma: any): Promise<{ checked: number; handled: number; error?: string }> {
  if (process.env.AGENT_ENABLED !== "true") return { checked: 0, handled: 0 };
  // Weekend: don't process replies either — handling one sends mail (a quote
  // to a customer, a forward to Mary). Messages are simply left unread and
  // picked up Monday; nothing is lost because agentLastMsgAt isn't stamped.
  if (isWeekendET()) return { checked: 0, handled: 0 };
  const client = getGraphClient();
  if (!client) return { checked: 0, handled: 0, error: "graph not configured" };

  // Fetch recent mail regardless of read state — an owner opening a reply in
  // Outlook must NOT hide it from the agent. We de-dupe per lead via
  // agentLastMsgAt instead of relying on the unread flag. Benjy 7/7.
  // Polls BOTH the current identity mailbox and the legacy Albert mailbox during
  // the Jessica cutover, so in-flight threads keep working. Benjy 7/9.
  const items: any[] = [];
  // 10 days, not 5: a skipped cron run (Hobby crons are best-effort) plus a
  // weekend could push an unhandled reply out of the window permanently.
  const cutoff = new Date(Date.now() - 10 * 24 * 3600 * 1000).toISOString();
  for (const box of READ_MAILBOXES) {
    try {
      const res = await client
        .api(`/users/${box}/mailFolders/Inbox/messages`)
        .filter(`receivedDateTime ge ${cutoff}`)
        .orderby("receivedDateTime desc")   // NEWEST first — a busy mailbox has >100 msgs in 5d; asc missed recent replies
        .top(200)
        .select("id,subject,from,toRecipients,ccRecipients,bodyPreview,receivedDateTime,hasAttachments,conversationId,internetMessageId")
        .get();
      for (const m of (res.value || [])) { m._mb = box; items.push(m); }
    } catch (e) {
      console.error(`[agent inbox] read failed for ${box} — needs Mail.ReadWrite app permission`, e);
      if (items.length === 0 && box === READ_MAILBOXES[READ_MAILBOXES.length - 1]) return { checked: 0, handled: 0, error: "mail read failed (Mail.ReadWrite not granted?)" };
    }
  }

  // PROCESS OLDEST-FIRST. Fetching desc gets the freshest 200, but handling
  // newest-first swallowed older unhandled replies: processing a newer message
  // stamps agentLastMsgAt, and anything older then looks already-handled.
  // Sunny Brooke (7/17): Mary's "too big" reply at 6:45pm was skipped because
  // the customer's 6:50pm artwork email was processed first — she was then
  // nudged for days on a job she'd already declined (Benjy 7/20).
  items.sort((a, b) => new Date(a.receivedDateTime).getTime() - new Date(b.receivedDateTime).getTime());

  // The same message often exists in BOTH polled mailboxes (owners are CC'd)
  // with delivery-skewed timestamps, which double-processed it (duplicate
  // forwards to Mary). De-dupe by internetMessageId within the run.
  const seenMsgIds = new Set<string>();
  const preDedupe = items.length;
  const deduped: any[] = [];
  for (const m of items) {
    const key = m.internetMessageId || m.id;
    if (seenMsgIds.has(key)) continue;
    seenMsgIds.add(key);
    deduped.push(m);
  }
  items.length = 0; items.push(...deduped);
  if (preDedupe !== items.length) console.log(`[agent inbox] cross-mailbox de-dupe: ${preDedupe} -> ${items.length}`);

  let handled = 0;
  for (const m of items) {
    const MAILBOX = m._mb; // the mailbox this message lives in
    const from = m.from?.emailAddress?.address?.toLowerCase();
    if (!from) continue;

    // FORWARDED ESTIMATE -> CSR QUEUE (Benjy 11/17). A C&D salesperson or CSR
    // forwards Mary's estimate to Jessica with "New job" in the subject; it
    // becomes a filled-in handoff in the CSR queue. Never a customer reply.
    if (MAILBOX.toLowerCase() === AGENT_MAILBOX.toLowerCase() && isNewJobSubject(m.subject) && from.endsWith("@cndprinting.com")) {
      try { if (await handleNewJobEmail(prisma, client, m, MAILBOX)) { handled++; continue; } }
      catch (e) { console.error("[agent inbox] estimate intake failed", e); }
    }

    // REPLY-TO-APPROVE (Benjy 7/23): an owner replying "approved" to the
    // "Approve quote: X" email sends Mary's quote — no link click needed.
    // Only fires on a held quote (quote_received); once sent, re-polls no-op.
    if (OWNERS.some((o) => o.toLowerCase() === from)) {
      const subj = (m.subject || "").replace(/^((re|fw|fwd):\s*)+/i, "").trim();
      // Same idea for "Approve decline: X" (Benjy 12/10/26). Only a plain yes sends it.
      const dm = subj.match(/^approve decline:\s*(.+)$/i);
      if (dm) {
        const lead = await prisma.lead.findFirst({ where: { companyName: { equals: dm[1].trim(), mode: "insensitive" }, agentStatus: "decline_pending" }, orderBy: { updatedAt: "desc" } });
        if (lead) {
          let txt = (m.bodyPreview || "").trim();
          try {
            const fm: any = await client.api(`/users/${MAILBOX}/messages/${m.id}`).header("Prefer", 'outlook.body-content-type="text"').select("uniqueBody").get();
            if (fm?.uniqueBody?.content?.trim()) txt = fm.uniqueBody.content.trim();
          } catch { /* preview fallback */ }
          const ans = declineAnswer(txt);
          try { await client.api(`/users/${MAILBOX}/messages/${m.id}`).patch({ isRead: true }); } catch { /* ignore */ }
          const said = ans === "send" ? await sendDecline(prisma, lead) : ans === "quote" ? await keepQuoting(prisma, lead) : false;
          if (said) {
            await agentSend({ to: OWNERS, subject: `${ans === "send" ? "Decline sent" : "Still quoting"}: ${lead.companyName}`, body: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;"><p>${from.split("@")[0]} replied. ${ans === "send" ? `I told <strong>${lead.companyName}</strong> we can't make it and moved the lead to Lost.` : `I did not decline <strong>${lead.companyName}</strong>. It's back with Mary for a quote.`}</p></div>` });
            handled++;
          }
          continue;
        }
      }
      // "Approve flexible quote: X" (Benjy 12/10/26). Only a plain yes, newer than the newest price.
      const { flexLeadBySubject, sendFlexQuote } = await import("@/lib/agent/flex-quote");
      const fl = await flexLeadBySubject(prisma, subj);
      if (fl) {
        const asked = lastReviewAt(fl.agentLog), got = new Date(m.receivedDateTime), seen = `reply ${got.toISOString()}`;
        if (!asked || got <= asked || (fl.agentLog || "").includes(seen)) continue;
        let txt = (m.bodyPreview || "").trim();
        try {
          const fm: any = await client.api(`/users/${MAILBOX}/messages/${m.id}`).header("Prefer", 'outlook.body-content-type="text"').select("uniqueBody").get();
          if (fm?.uniqueBody?.content?.trim()) txt = fm.uniqueBody.content.trim();
        } catch { /* preview fallback */ }
        try { await client.api(`/users/${MAILBOX}/messages/${m.id}`).patch({ isRead: true }); } catch { /* ignore */ }
        const problem = flexAnswer(txt) === "send" ? await sendFlexQuote(prisma, fl) : "I only send on a plain \"approved\".";
        const note = (subject: string, html: string) => agentSend({ ownersOnly: true, to: problem ? from : OWNERS, subject, body: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;">${html}</div>` });
        const name = fl.companyName.replace(/</g, "&lt;");
        if (!problem) await note(`Quote sent: ${fl.companyName}`, `<p>Approved by reply (${from.split("@")[0]}). The quote for <strong>${name}</strong> went to the customer and follow-ups are scheduled.</p>`);
        else {
          let log: any[] = []; try { log = JSON.parse(fl.agentLog || "[]"); } catch { /* start over */ }
          await prisma.lead.update({ where: { id: fl.id }, data: { agentLog: JSON.stringify([...log, { at: new Date().toISOString(), event: `Held Nitay's ${seen}` }].slice(-50)) } });
          await note(`Not sent yet: ${fl.companyName}`, `<p>I got your reply on <strong>${name}</strong> but I haven't sent anything. ${problem} To change the price, pass it to Mary or take it over, <a href="${BASE}/agent?id=${fl.id}&token=${fl.agentToken}&do=flex">open the quote</a>.</p>`);
        }
        handled++;
        continue;
      }
      const am = subj.match(/^approve quote:\s*(.+)$/i);
      if (am) {
        const lead = await prisma.lead.findFirst({
          where: { companyName: { equals: am[1].trim(), mode: "insensitive" }, agentStatus: "quote_received" },
          orderBy: { updatedAt: "desc" },
        });
        if (lead) {
          let txt = (m.bodyPreview || "").trim();
          try {
            const fm: any = await client.api(`/users/${MAILBOX}/messages/${m.id}`).header("Prefer", 'outlook.body-content-type="text"').select("uniqueBody").get();
            if (fm?.uniqueBody?.content?.trim()) txt = fm.uniqueBody.content.trim();
          } catch { /* preview fallback */ }
          const newText = txt.split(/On \w{3}, \w{3} \d|From: /)[0];
          const yes = /\b(approved?|send it|send|yes|go ahead|ok(ay)?|looks good|lgtm)\b/i.test(newText);
          const no = /\b(no\b|don'?t|do not|hold|wait|revise|stop|cancel)\b/i.test(newText);
          try { await client.api(`/users/${MAILBOX}/messages/${m.id}`).patch({ isRead: true }); } catch { /* ignore */ }
          if (yes && !no) {
            const { sendQuotePdfToCustomer, sendCustomerQuote, agentSend: send2 } = await import("@/lib/agent/agent");
            if (lead.agentQuoteMsgId) await sendQuotePdfToCustomer(prisma, lead);
            else await sendCustomerQuote(prisma, lead);
            const who = from.split("@")[0];
            await send2({ to: OWNERS, subject: `Quote sent: ${lead.companyName}`, body: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;"><p>Approved by reply (${who}) - Mary's quote for <strong>${lead.companyName}</strong> is on its way to the customer. Follow-ups are scheduled.</p></div>` });
            handled++;
          }
          // Negative or ambiguous reply → keep holding; the link still works.
          continue;
        }
      }
    }

    // Mary replied to a "Quote needed" handoff with her price. Match it to the
    // awaiting-Mary lead by the company name in the subject, and treat her reply
    // as the quote. (She just emails Albert back — never sees the system.)
    // Shayla (shipping) answers freight asks in the same internal threads —
    // her replies are read exactly like Mary's: "working on it" = grace,
    // a $ figure = quote for owner approval (Benjy 7/23, St.Agave freight).
    if (from === MARY.toLowerCase() || from === SHAYLA.toLowerCase()) {
      const conv = m.conversationId;
      const subjectLc = (m.subject || "").toLowerCase();
      // Match by conversation first — Mary may reply in her own thread OR in the
      // customer thread — then fall back to company name in the subject.
      const agentScope = { OR: [{ pipelineStage: "LEAD" }, { pipelineStage: "QUALIFIED", ownerName: { equals: "Jessica", mode: "insensitive" as const } }] };
      // Match against ANY live agent state, not just awaiting_mary (Benjy 7/27:
      // "we keep missing Mary's responses"). She often sends a SECOND email —
      // a revised price, an answer, freight from Shayla — after the lead has
      // moved to quote_received/needs_owner/sent, and those were dropped on the
      // floor because the matcher only looked at awaiting_mary.
      const LIVE_FOR_INTERNAL = ["awaiting_mary", "flex_review", "decline_pending", "quote_received", "needs_owner", "needs_info", "awaiting_customer_file", "awaiting_customer_info", "info_nudge_1", "sent", "followup_1", "followup_2", "followup_3", "quote_no_reply", "replied"];
      // Match on the AGENT's own conversation/state, NOT on who owns the lead
      // (Benjy 7/27): embe is Suzanne's but the agent had asked Mary for that
      // quote, and her reply was being dropped because the owner wasn't
      // Jessica. If the agent started the thread, the agent finishes it.
      let ml: any = conv ? await prisma.lead.findFirst({ where: { agentStatus: { in: LIVE_FOR_INTERNAL }, OR: [{ agentMaryConvId: conv }, { agentConvId: conv }] }, orderBy: { updatedAt: "desc" } }) : null;
      if (!ml) {
        const open = await prisma.lead.findMany({ where: { agentStatus: { in: LIVE_FOR_INTERNAL } }, orderBy: { updatedAt: "desc" }, take: 80 });
        ml = open.find((l: any) => companyMatches(l.companyName, subjectLc)) || null;
      }
      // A REAL PERSON owns it → Jessica works only her own leads (Benjy 7/27).
      // Log what Mary/Shayla said, hand it to the owner, and stand down. This
      // is the rule that keeps the agent out of Suzanne's/Albert's accounts.
      const HUMAN_OWNERS = ["benjy", "nitay", "albert", "shimmie", "suzanne", "mary"];
      if (ml && HUMAN_OWNERS.includes((ml.ownerName || "").trim().toLowerCase())) {
        const who = from === MARY.toLowerCase() ? "Mary" : "Shayla";
        if (already(ml, m)) continue; // logged on an earlier poll
        const fwd = await forwardToOwner(prisma, client, m, ml, `${who} replied after the lead moved to ${ml.ownerName}.`);
        try {
          await prisma.lead.update({ where: { id: ml.id }, data: {
            agentStatus: "owner_handling", agentNextAt: null, stage: "Owner handling - agent stood down", agentLastMsgAt: new Date(m.receivedDateTime),
            commentary: `${ml.commentary || ""}
[${who}] ${new Date().toLocaleDateString("en-US")}: ${(m.subject || "").slice(0, 90)} - ${(m.bodyPreview || "").slice(0, 200)}${fwd ? ` (forwarded to ${fwd})` : ""}`.slice(0, 8000),
          } });
        } catch { /* non-fatal */ }
        try { await client.api(`/users/${MAILBOX}/messages/${m.id}`).patch({ isRead: true }); } catch { /* ignore */ }
        handled++;
        continue;
      }

      if (!ml) {
        // No live agent thread. Does the lead exist at all under a human?
        // Holy Toast (Albert), Tempted (Albert), Cardon (nobody) all got
        // flagged as "unmatched" — but a human-run lead is NOT the agent's
        // business: log it on the record and stay silent (Benjy 7/27).
        const human = await prisma.lead.findMany({ orderBy: { updatedAt: "desc" }, take: 400, select: { id: true, companyName: true, commentary: true, ownerName: true, agentStatus: true, agentLastMsgAt: true } });
        const owned = human.find((l: any) => companyMatches(l.companyName, subjectLc));
        if (owned) {
          const who = from === MARY.toLowerCase() ? "Mary" : "Shayla";
          if (already(owned, m)) continue; // logged on an earlier poll
          const fwd = owned.agentStatus === "owner_handling" || !/^(jessica|tbd)?$/i.test(String(owned.ownerName || "").trim())
            ? await forwardToOwner(prisma, client, m, owned, `${who} replied on a lead Jessica handed off.`) : null;
          try {
            await prisma.lead.update({ where: { id: owned.id }, data: { agentLastMsgAt: new Date(m.receivedDateTime), commentary: `${owned.commentary || ""}
[${who}] ${new Date().toLocaleDateString("en-US")}: ${(m.subject || "").slice(0, 90)} - ${(m.bodyPreview || "").slice(0, 160)}${fwd ? ` (forwarded to ${fwd})` : ""}`.slice(0, 8000) } });
          } catch { /* non-fatal */ }
          try { await client.api(`/users/${MAILBOX}/messages/${m.id}`).patch({ isRead: true }); } catch { /* ignore */ }
          handled++;
          continue; // ${owned.ownerName} owns it and is already on the thread
        }
      }
      if (!ml) {
        // No lead at all. Mary/Shayla are quoting a job the team sources and
        // runs itself — self-sourced qualified work, or freight on an existing
        // job — none of which is the agent's business. Stay silent: no digest,
        // no owner email. The "Quote emails with no matching lead" summary was
        // pure inbox noise and is gone (Benjy 8/18). The agent only speaks up on
        // leads it is actually handling, flagged-date reminders, and genuine
        // asks for help.
        continue;
      }
      // Already handled this message (even if an owner opened it since)? skip.
      if (ml.agentLastMsgAt && new Date(m.receivedDateTime) <= new Date(ml.agentLastMsgAt)) continue;
      try { await client.api(`/users/${MAILBOX}/messages/${m.id}`).patch({ isRead: true }); } catch { /* ignore */ }
      try { await prisma.lead.update({ where: { id: ml.id }, data: { agentLastMsgAt: new Date(m.receivedDateTime) } }); } catch { /* ignore */ }
      const preview = (m.bodyPreview || "").trim();

      // Mary is out of office → give her a quiet 2-day grace, no owner alert,
      // and the normal nudge cadence resumes after. Benjy 7/13.
      if (isAutoReply(m.subject, preview)) {
        await prisma.lead.update({ where: { id: ml.id }, data: { agentNextAt: new Date(Date.now() + 2 * 24 * 3600 * 1000) } });
        handled++;
        continue;
      }

      // Nitay has the flexible part; Mary is pricing the rest (a carton, a display).
      // Hers goes to him so one person answers the customer. Nothing is sent from here.
      if (ml.agentStatus === "flex_review") {
        try { await client.api(`/users/${MAILBOX}/messages/${m.id}/forward`).post({ toRecipients: [{ emailAddress: { address: NITAY } }], comment: `${from === MARY.toLowerCase() ? "Mary" : "Shayla"} replied on ${ml.companyName}. You have the pouch quote for this one, so please add this to it: ${BASE}/agent?id=${ml.id}&token=${ml.agentToken}&do=flex` }); }
        catch (e) { console.error("[agent inbox] forward to Nitay failed", e); }
        try { await prisma.lead.update({ where: { id: ml.id }, data: { commentary: `${ml.commentary || ""}
[${from === MARY.toLowerCase() ? "Mary" : "Shayla"}] ${new Date().toLocaleDateString("en-US")}: ${preview.slice(0, 250)} (forwarded to Nitay)`.slice(0, 8000) } }); } catch { /* non-fatal */ }
        handled++;
        continue;
      }

      // Mary quotes via an attached PDF → store it and route to the owners for
      // one-click approval to forward it (with a cover note) to the customer.
      if (m.hasAttachments) {
        await prisma.lead.update({ where: { id: ml.id }, data: { agentStatus: "quote_received", stage: "Quote received", agentQuoteMsgId: m.id, agentNextAt: new Date(Date.now() + 24 * 3600 * 1000) } });
        const link = `${BASE}/agent?id=${ml.id}&token=${ml.agentToken}&do=approve`;
        await agentSend({ to: OWNERS, subject: `Approve quote: ${ml.companyName}`, body: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;"><p>Mary sent the quote for <strong>${ml.companyName}</strong> (attached to her email).</p>${preview ? `<blockquote style="color:#555;border-left:3px solid #ddd;padding-left:10px;">${preview.replace(/</g, "&lt;")}</blockquote>` : ""}<p>Review her email and attachment, then forward it to the customer:</p><p><a href="${link}" style="display:inline-block;background:#27AAE1;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:bold;">Approve &amp; send to customer</a></p></div>` });
        handled++;
        continue;
      }

      // Otherwise pull her full message text (uniqueBody = just her new content).
      let reply = preview;
      try {
        const full: any = await client.api(`/users/${MAILBOX}/messages/${m.id}`).header("Prefer", 'outlook.body-content-type="text"').select("uniqueBody").get();
        if (full?.uniqueBody?.content) reply = full.uniqueBody.content.trim();
      } catch { /* fall back to preview */ }

      // UNDERSTAND Mary's reply, don't just pattern-match it (Benjy 7/14 — "too
      // big for our equipment" / "this is corrugated" must stop the chase, not
      // trigger another nudge). Falls back to the old $-check if Claude is off.
      let mCls: { kind: string; reason: string; customerText: string; corrugated: boolean; otherBlocker: boolean } | null = null;
      try { const { classifyMaryReply } = await import("@/lib/agent/claude"); mCls = await classifyMaryReply({ company: ml.companyName, reply }); } catch { /* fall back */ }
      const mKind = mCls?.kind || (/\$/.test(reply) ? "quote" : "working");
      const quoted = (t: string) => `<blockquote style="color:#555;border-left:3px solid #ddd;padding-left:10px;">${t.slice(0, 600).replace(/</g, "&lt;")}</blockquote>`;

      if (mKind === "quote" && /\$/.test(reply)) {
        await onMaryQuote(prisma, ml, reply); // has a price → run it as the quote
      } else if (mKind === "partial") {
        // She can do part of it, or pricing is coming: we ARE quoting. The customer hears nothing yet.
        await prisma.lead.update({ where: { id: ml.id }, data: { agentStatus: "awaiting_mary", stage: "Awaiting Mary", agentDraft: null, agentNextAt: new Date(Date.now() + 2 * 24 * 3600 * 1000), commentary: `${ml.commentary || ""}
[Agent] Mary is quoting this, but not all of it: ${mCls?.reason || "see her reply"}`.slice(0, 8000) } });
        await agentSend({ to: OWNERS, subject: `Mary is quoting part of ${ml.companyName}`, body: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;"><p>Mary is quoting <strong>${ml.companyName}</strong>, but there's a part we can't do. I haven't told the customer, so please mention it when the quote goes out. Her note:</p>${quoted(reply)}</div>` });
      } else if (mKind === "cannot_do") {
        if (mCls?.corrugated && !mCls?.otherBlocker) {
          // Only blocker is corrugated → run the standard play: propose a
          // heavier folding carton to the customer and stop chasing Mary.
          const { suggestFoldingCarton } = await import("@/lib/agent/agent");
          const fresh = await prisma.lead.findUnique({ where: { id: ml.id } });
          const how = await suggestFoldingCarton(prisma, { ...fresh, productName: fresh.productCategory });
          if (how === "escalated") {
            await agentSend({ to: OWNERS, subject: `Needs you: ${ml.companyName} - customer OK with carton, Mary says corrugated`, body: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;"><p><strong>${ml.companyName}</strong> already said a heavier folding carton works, but Mary no-bid it again as corrugated. I have not emailed the customer again. Please decide: quote it on carton board, or tell the customer we can't.</p><p>Mary's note:</p>${quoted(reply)}</div>` });
          } else {
            await agentSend({ to: OWNERS, subject: `FYI - ${ml.companyName} is corrugated; proposed folding carton`, body: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;"><p>Mary flagged <strong>${ml.companyName}</strong> as corrugated (we don't make corrugated), so I stopped chasing her and asked the customer whether a heavier folding carton works. Her note:</p>${quoted(reply)}</div>` });
          }
        } else {
          // Hard blocker (size / process): draft the decline and wait for an owner's
          // OK. Never emailed to the customer on its own (Benjy 12/10/26).
          await holdDecline(prisma, ml, mCls?.reason || "", reply, mCls?.customerText || "");
        }
      } else if (mKind === "needs_from_customer" && maryJustNeedsUpload(mCls?.reason || "") && await sendMaryUploads(prisma, ml)) {
        // She asked for artwork the customer already uploaded. Sent her the link; the customer is not emailed.
      } else if (mKind === "needs_from_customer" && ml.contactEmail) {
        // Mary needs something from the CUSTOMER (art file, dieline, sample) →
        // relay her ask; the customer's reply routes back through the agent.
        await agentCustomerSend(prisma, ml, { body: `<div style="font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;font-size:14px;line-height:1.6;"><p>Hi ${(ml.contactName || "there").trim().split(/\s+/)[0].replace(/["'“”]/g, "") || "there"},</p><p>Quick update on your quote: to finish it up, we need ${(mCls?.customerText || "one more item from you to complete the estimate").replace(/</g, "&lt;")}. If you can send that over by reply, we'll keep things moving right away.</p><p>Best regards,<br>${leadAgentName(ml)}</p></div>`, copyAttachmentsFrom: m.id });
        await prisma.lead.update({ where: { id: ml.id }, data: { agentStatus: "awaiting_customer_file", stage: "Waiting on customer (for Mary)", agentNextAt: new Date(Date.now() + 2 * 24 * 3600 * 1000), commentary: `${ml.commentary || ""}
[Agent] Mary needs from the customer: ${mCls?.reason || "(see her reply)"}. Relayed the ask; chase paused until they respond.`.slice(0, 8000) } });
        await agentSend({ to: OWNERS, subject: `FYI - asked ${ml.companyName} for what Mary needs`, body: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;"><p>Mary needs something from <strong>${ml.companyName}</strong>${mCls?.reason ? ` (${mCls.reason})` : ""} - I've relayed the ask to the customer and paused her chase. Her note:</p>${quoted(reply)}</div>` });
      } else {
        // Genuinely still working it — give Mary room, keep the normal cadence.
        const grace = new Date(Date.now() + 2 * 24 * 3600 * 1000);
        await prisma.lead.update({ where: { id: ml.id }, data: { agentNextAt: grace, ...(ml.agentStatus === "decline_pending" ? { agentStatus: "awaiting_mary", stage: "Awaiting Mary", agentDraft: null } : {}) } });
        await agentSend({ to: OWNERS, subject: `Mary replied on ${ml.companyName}`, body: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;"><p>Mary replied on <strong>${ml.companyName}</strong> (working on it, no price yet):</p>${quoted(reply)}<p>The agent will keep following up until the quote is in.</p></div>` });
      }
      handled++;
      continue;
    }

    // Match to a lead the agent is actively chasing. We do NOT touch messages
    // that aren't agent replies — leave the rest of the mailbox untouched.
    const lead = await prisma.lead.findFirst({
      where: {
        contactEmail: { equals: from, mode: "insensitive" },
        OR: [
          { pipelineStage: "LEAD", agentStatus: { in: ["decline_pending", "flex_review", "awaiting_customer_info", "info_nudge_1", "awaiting_mary", "quote_received", "sent", "followup_1", "followup_2", "followup_3", "quote_no_reply", "mailercity_qualifying", "awaiting_customer_file"] } },
          { pipelineStage: "QUALIFIED", ownerName: { equals: "Jessica", mode: "insensitive" }, agentStatus: { in: ["decline_pending", "flex_review", "awaiting_customer_info", "info_nudge_1", "awaiting_mary", "quote_received", "sent", "followup_1", "followup_2", "followup_3", "quote_no_reply", "mailercity_qualifying", "awaiting_customer_file", "closed"] } }, // agent-run qualified leads (Benjy 7/15)
          { pipelineStage: "LOST", agentStatus: "declined" }, // customer came back after a can't-produce decline (revised specs?)
        ],
      },
      orderBy: { updatedAt: "desc" },
    });
    if (!lead) {
      const held = await prisma.lead.findFirst({ where: { contactEmail: { equals: from, mode: "insensitive" }, agentStatus: { in: ["owner_handling", "sales_hold"] }, pipelineStage: { in: ["LEAD", "QUALIFIED"] } }, orderBy: { updatedAt: "desc" } });
      // Reply to the receipt email during the sales review: the team was copied;
      // note it so Jessica doesn't start blind when the review time is up.
      if (held && held.agentStatus === "sales_hold" && !already(held, m)) {
        const { REPLIED_IN_HOLD } = await import("@/lib/agent/sales-hold");
        try { await prisma.lead.update({ where: { id: held.id }, data: { agentLastMsgAt: new Date(m.receivedDateTime), agentLog: logLine(held.agentLog, REPLIED_IN_HOLD), commentary: `${held.commentary || ""}
[Customer replied during sales review] ${new Date().toLocaleDateString("en-US")}: ${(m.subject || "").slice(0, 90)} - ${(m.bodyPreview || "").slice(0, 200)}`.slice(0, 8000) } }); } catch { /* non-fatal */ }
        handled++;
        continue;
      }
      if (held && !already(held, m)) {
        const fwd = await forwardToOwner(prisma, client, m, held, "The customer replied after Jessica handed the lead off.");
        try { await prisma.lead.update({ where: { id: held.id }, data: { agentLastMsgAt: new Date(m.receivedDateTime), commentary: `${held.commentary || ""}
[Customer replied] ${new Date().toLocaleDateString("en-US")}: ${(m.subject || "").slice(0, 90)} - ${(m.bodyPreview || "").slice(0, 200)}${fwd ? ` (forwarded to ${fwd})` : ""}`.slice(0, 8000) } }); } catch { /* non-fatal */ }
        handled++;
      }
      continue;
    }
    // Skip if we already handled this message (an owner may have opened it since).
    if (lead.agentLastMsgAt && new Date(m.receivedDateTime) <= new Date(lead.agentLastMsgAt)) continue;

    // Mark handled (read + timestamp) before processing so we never double-handle.
    try { await client.api(`/users/${MAILBOX}/messages/${m.id}`).patch({ isRead: true }); } catch { /* ignore */ }
    try { await prisma.lead.update({ where: { id: lead.id }, data: { agentLastMsgAt: new Date(m.receivedDateTime) } }); } catch { /* ignore */ }

    // Pull the FULL new-content text (uniqueBody) before ANY classification or
    // drafting. bodyPreview truncates at ~255 chars and once hid a freight
    // question mid-message (Benjy 7/19, Gino at St.Agave) — the agent must read
    // the whole message, never the preview.
    let fullText = (m.bodyPreview || "").trim();
    try {
      const fullMsg: any = await client.api(`/users/${MAILBOX}/messages/${m.id}`).header("Prefer", 'outlook.body-content-type="text"').select("uniqueBody").get();
      if (fullMsg?.uniqueBody?.content?.trim()) fullText = fullMsg.uniqueBody.content.trim();
    } catch { /* fall back to preview */ }

    // A pure pleasantry on an already-declined lead ("no problem, thanks for
    // letting me know") ends the conversation — log it quietly, never draft a
    // reply or task the owners (Benjy 7/16, Jo at No.1 Flowers).
    if (lead.agentStatus === "declined") {
      const txt = fullText.split(/On \w{3}, \w{3} \d|From: /)[0].trim(); // strip quoted history
      const pleasantry = txt.length < 350 && !txt.includes("?") && /thank|thanks|no problem|appreciate|understood|got it|all good|take care|okay|ok/i.test(txt) && !/quote|price|order|need|can you|could you|would you|spec|size|change/i.test(txt);
      if (pleasantry) {
        try { await prisma.lead.update({ where: { id: lead.id }, data: { commentary: `${lead.commentary || ""}
[Agent] Customer acknowledged the decline graciously ("${txt.slice(0, 80)}") - conversation closed, no action needed.`.slice(0, 8000) } }); } catch { /* ignore */ }
        handled++;
        continue;
      }
    }

    // Out-of-office auto-reply → NOT a real customer reply. The address is
    // verified; leave the status and follow-up clock exactly as they are so the
    // normal cadence continues. Never draft a response to a robot. Benjy 7/13.
    if (isAutoReply(m.subject, m.bodyPreview)) {
      try { await prisma.lead.update({ where: { id: lead.id }, data: { commentary: `${lead.commentary || ""}\n[Agent] Out-of-office auto-reply received - address verified, follow-ups continue as scheduled`.slice(0, 8000) } }); } catch { /* ignore */ }
      handled++;
      continue;
    }

    // MailerCity lane: they answered the qualifying questions → capture and hand
    // to the owners. The agent never quotes these or involves Mary.
    if (lead.source === "mailercity") {
      await onMailerCityReply(prisma, lead, fullText);
      handled++;
      continue;
    }

    // Customer sent what Mary was waiting on (art file / dieline / answer) →
    // forward it to Mary with attachments and resume the quote clock.
    if (lead.agentStatus === "awaiting_customer_file") {
      const preview = fullText.slice(0, 1500);
      await agentMarySend(prisma, lead, {
        body: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;"><p>Hi Mary,</p><p>${lead.companyName}${lead.contactName ? ` (${lead.contactName})` : ""} sent over what you needed${m.hasAttachments ? " (attached)" : ""}. Over to you for the quote. Thanks,<br>${leadAgentFirst(lead)}</p>${preview ? `<blockquote style="color:#555;border-left:3px solid #ddd;padding-left:10px;">${preview.replace(/</g, "&lt;")}</blockquote>` : ""}</div>`,
        copyAttachmentsFrom: m.id,
      });
      await prisma.lead.update({ where: { id: lead.id }, data: { agentStatus: "awaiting_mary", stage: "Awaiting Mary", agentNextAt: new Date(Date.now() + 24 * 3600 * 1000) } });
      handled++;
      continue;
    }

    // Nitay has this one (flexible packaging): fold in what they said, reprice, send it to him again.
    if (lead.agentStatus === "flex_review") {
      const { kickoffFlex } = await import("@/lib/agent/flex-quote");
      let atts: { name: string; contentType: string; base64Content: string }[] = [];
      if (m.hasAttachments) {
        try { const { fetchAttachments } = await import("@/lib/email/graph-client"); atts = (await fetchAttachments(MAILBOX, m.id)).filter((a) => a.size <= 3 * 1024 * 1024); } catch { /* best-effort */ }
      }
      const commentary = `${(lead.commentary || "").replace(/\n*\[Agent\] (Priced on FlexPack|Flexible packaging, sent to Nitay)[^\n]*/g, "")}\n\n[Customer's reply, verbatim] ${fullText}`.slice(0, 8000);
      await prisma.lead.update({ where: { id: lead.id }, data: { commentary } });
      await kickoffFlex(prisma, { ...lead, commentary }, { update: fullText, attachments: atts });
      handled++;
      continue;
    }

    // CASE 0: we're already quoting (Mary has it / owners reviewing). A customer
    // reply here is usually artwork or more detail — forward it to Mary, copy owners.
    if (lead.agentStatus === "awaiting_mary" || lead.agentStatus === "quote_received" || lead.agentStatus === "decline_pending") {
      const preview = fullText.slice(0, 1500);
      await agentMarySend(prisma, lead, {
        body: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;"><p>Hi Mary,</p><p>${lead.companyName}${lead.contactName ? ` (${lead.contactName})` : ""} just sent this through${m.hasAttachments ? " (artwork attached)" : ""}. Please factor it into the quote. Thanks,<br>${leadAgentFirst(lead)}</p>${preview ? `<blockquote style="color:#555;border-left:3px solid #ddd;padding-left:10px;">${preview.replace(/</g, "&lt;")}</blockquote>` : ""}</div>`,
        copyAttachmentsFrom: m.id,
      });
      handled++;
      continue;
    }

    // CASE 1: the customer answered our spec questions → fold the answers into
    // the brief and hand a complete package to Mary to quote.
    if (lead.agentStatus === "awaiting_customer_info" || lead.agentStatus === "info_nudge_1") {
      let res: { merged: string; quotable: boolean; reason: string } | null = null;
      try {
        const { mergeCustomerAnswers } = await import("@/lib/agent/claude");
        res = await mergeCustomerAnswers({ productName: lead.productCategory || "project", priorBrief: lead.commentary || "", reply: fullText });
      } catch { /* fall back to raw append */ }
      const commentary = res?.merged
        ? `${res.merged}\n\n[Customer's reply, verbatim] ${fullText}`.slice(0, 4000)
        : `${lead.commentary || ""}\n\n[Customer answered] ${fullText}`.slice(0, 4000);

      // Not actually a print/packaging quote (vendor pitch, misrouted, spam)?
      // Do NOT hand it to Mary — flag it for the owners to close out.
      if (res && res.quotable === false) {
        await prisma.lead.update({ where: { id: lead.id }, data: { commentary, agentStatus: "disqualified", agentNextAt: null, pipelineStage: "LOST", stage: "Not a quote" } });
        await agentSend({ to: OWNERS, subject: `Not a quote: ${lead.companyName}`, body: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#1a1a1a;"><p>Heads up - <strong>${lead.companyName}</strong> replied, and it is not a print or packaging inquiry, so I did not send it to Mary.</p><p><strong>Why:</strong> ${res.reason || "the sender is not seeking a printing or packaging quote."}</p><p><strong>Their reply:</strong> "${fullText.slice(0, 500)}"</p><p>Safe to close this one out (move to Lost) whenever.</p></div>` });
        handled++;
        continue;
      }

      await prisma.lead.update({ where: { id: lead.id }, data: { commentary, agentLog: lead.agentLog } });
      const fresh = await prisma.lead.findUnique({ where: { id: lead.id } });
      const { kickoffAgent } = await import("@/lib/agent/agent");
      await kickoffAgent(prisma, { ...fresh, productName: fresh.productCategory });
      handled++;
      continue;
    }

    // CASE 2: a reply after the quote went out — draft a response for approval.
    // Draft a reply (Claude) — falls back to a human handoff if no key.
    let draft: string | null = null;
    try {
      const claude = getClaude();
      if (claude) {
        const sys = `You write replies to customers for C&D Printing & Packaging. Understated, warm, professional — no hype, no emoji, no exclamation points. Address their message directly, keep it short, propose a clear next step. Use the customer's FIRST name only (never the full name). Sign off with just the name "${leadAgentName(lead)}" (a company signature is appended automatically). Never use em dashes or en dashes (— –); use commas, periods, or parentheses instead, so it doesn't read as AI-written. Output ONLY the inner HTML body (<p>, <strong>, <br>). Don't invent prices or commitments beyond what's in the quote. ${isFlexFamily(lead) ? flexTimingRule() : "If the customer asks about timing, our standard lead time is 2 to 3 weeks after we receive payment and final approval of the quote, and we can prioritize when they have a deadline."}` + BREVITY;;
        // Benjy 9/24 ("we say Toothily ... why not say his name Anthony"): the
        // prompt never told the model the person's name, so it greeted the company.
        const first = firstName(lead.contactName);
        const u = `The person's first name is ${first || "(unknown)"}; the company is ${lead.companyName}. Open with "Hi ${first || "there"}," and never greet the company by name.\nThey replied to our quote for ${lead.productName}.\nOur quote was:\n${lead.agentQuote || "(not recorded)"}\n\nTheir message:\n${fullText}`;
        const r = await claude.messages.create({ model: "claude-opus-4-8", max_tokens: 1024, system: sys, messages: [{ role: "user", content: u }] });
        const t: any = (r.content || []).find((b: any) => b.type === "text");
        draft = t?.text?.trim() || null;
        if (draft && isFlexFamily(lead)) draft = withFlexNote(draft);
        // Belt and braces: a greeting aimed at the company becomes the first name.
        if (draft && first) {
          const co = lead.companyName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          draft = draft.replace(new RegExp(`^(\\s*(?:<p>)?\\s*(?:Hi|Hello|Hey|Dear)\\s+)${co}(\\s*[,.!])`, "i"), `$1${first}$2`);
        }
      }
    } catch (e) { console.error("[agent inbox] draft failed", e); }

    // Benign acknowledgment (thanks / price works / waiting on a partner) → the
    // agent answers it directly and keeps the cadence; only substantive replies
    // (questions, changes, go-aheads) become an owner task (Benjy 7/19, Gino).
    let cCls: { kind: string; reason: string } | null = null;
    try { const { classifyCustomerReply } = await import("@/lib/agent/claude"); cCls = await classifyCustomerReply({ company: lead.companyName, reply: fullText }); } catch { /* review path */ }
    if (cCls?.kind === "benign" && draft) {
      await agentCustomerSend(prisma, lead, { body: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;">${draft}</div>` });
      const nextBenign = new Date(); nextBenign.setDate(nextBenign.getDate() + 12);
      await prisma.lead.update({ where: { id: lead.id }, data: { agentStatus: "sent", agentNextAt: nextBenign, agentDraft: null, commentary: `${lead.commentary || ""}
[Customer replied - benign] ${fullText.slice(0, 500)}
[Agent] Acknowledged directly (${cCls.reason || "no action needed"}); next check-in ${nextBenign.toISOString().slice(0, 10)}.`.slice(0, 8000) } });
      handled++;
      continue;
    }

    // Stop the chase, record the reply + draft, alert owners to approve a send.
    await prisma.lead.update({
      where: { id: lead.id },
      data: { agentStatus: "replied", agentNextAt: null, agentDraft: draft, commentary: `${lead.commentary || ""}\n\n[Customer replied] ${fullText}`.slice(0, 4000) },
    });
    const link = `${BASE}/agent?id=${lead.id}&token=${lead.agentToken}&do=reply`;
    const body = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;">
      <p><strong>${lead.companyName}</strong> replied to the quote:</p>
      <blockquote style="color:#555;border-left:3px solid #ddd;padding-left:10px;">${fullText.slice(0, 1500).replace(/</g, "&lt;")}</blockquote>
      ${draft ? `<p>Suggested reply (review &amp; edit before sending):</p><pre style="white-space:pre-wrap;background:#f7f7f7;padding:10px;border-radius:6px;font-family:inherit;">${draft.replace(/<[^>]+>/g, "").replace(/</g, "&lt;")}</pre>` : "<p>No draft (Claude not enabled).</p>"}
      <p><a href="${link}" style="display:inline-block;background:#27AAE1;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:bold;">Review &amp; send reply</a></p></div>`;
    await agentSend({ to: OWNERS, subject: `Lead replied: ${lead.companyName}`, body });
    handled++;
  }
  try {
    await prisma.cronRun.upsert({ where: { job: "agent-inbox" }, create: { job: "agent-inbox", ranAt: new Date() }, update: { ranAt: new Date() } });
  } catch { /* non-fatal */ }
  return { checked: items.length, handled };
}

// ── MailerCity feed (Benjy 7/8) ─────────────────────────────────────────────
// The MailerCity landing page (marketing.cndprinting.com) emails a "New
// MailerCity lead" notification from reports@cndprinting.com. We read those,
// parse the lead, drop it into Godzilla tagged source="mailercity" (so the
// outbound agent can never touch it), and kick off the qualifying email.
const MAILERCITY_MAILBOX = "bwaxman@cndprinting.com";
const REPORTS = "reports@cndprinting.com";

export async function pollMailerCityLeads(prisma: any): Promise<{ created: number }> {
  if (process.env.AGENT_ENABLED !== "true") return { created: 0 };
  const client = getGraphClient();
  if (!client) return { created: 0 };
  let items: any[] = [];
  try {
    // Targeted search (avoids paging the whole mailbox); newest are returned.
    const res = await client.api(`/users/${MAILERCITY_MAILBOX}/messages`)
      .search('"New MailerCity lead"')
      .top(25)
      .select("id,subject,from,body,receivedDateTime").get();
    items = (res.value || []).filter((m: any) => new Date(m.receivedDateTime).getTime() > Date.now() - 14 * 24 * 3600 * 1000);
  } catch (e) { console.error("[mailercity] read failed", e); return { created: 0 }; }

  let created = 0;
  for (const m of items) {
    const fromAddr = m.from?.emailAddress?.address?.toLowerCase();
    if (fromAddr !== REPORTS.toLowerCase()) continue;
    if (!/new mailercity lead/i.test(m.subject || "")) continue;
    const text = (m.body?.content || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;|’/g, "'").replace(/\s+/g, " ").trim();
    const email = (text.match(/Email\s+([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/i) || [])[1] || (text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/i) || [])[0];
    if (!email) continue;
    const name = ((text.match(/Name\s+(.+?)\s+Email/i) || [])[1] || "").trim() || null;
    if (isTestSubmission(email, name)) continue; // Habib/SlashPie tests (email OR name)
    const exists = await prisma.lead.findFirst({ where: { source: "mailercity", contactEmail: { equals: email, mode: "insensitive" } }, select: { id: true } });
    if (exists) continue; // already captured
    const lead = await prisma.lead.create({ data: {
      companyName: name || email,
      contactName: name,
      contactEmail: email,
      productCategory: "MailerCity",
      ownerName: "Jessica", // agent-owned until a human takes over (Benjy 7/13)
      source: "mailercity",
      pipelineStage: "LEAD",
      stage: "MailerCity - new",
      commentary: `MailerCity landing-page lead.\n${text.slice(0, 1500)}`,
      intakeRaw: JSON.stringify({ mailercityEmailId: m.id, receivedDateTime: m.receivedDateTime }),
      lastInteraction: new Date(),
    } });
    try { await kickoffMailerCity(prisma, lead); created++; } catch (e) { console.error("[mailercity] kickoff failed", lead.id, e); }
  }
  return { created };
}
