import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { isFlexFamily } from "@/lib/agent/flex-review";
import { leadMode, leadStage, leadType, leadRegion, leadOrigin, isStalled } from "@/lib/lead-view";
import { validateField, normalizeField, VALIDATED_FIELDS, type FieldName } from "@/lib/lead-validate";
import { linkLeadToCompany, similarRecords, normCompany, keyWord, findCompanyByName, archivedMessage, ensureCustomerCards, linkCustomerCards } from "@/lib/lead-company";

// Sales pipeline API (Benjy 6/26) — proprietary CRM, gated by the per-user
// pipelineAccess flag (not a role). Managers (Benjy/Nitay/Albert) see all.

async function gate() {
  const session = await getSession();
  if (!session) return { error: "Unauthorized", status: 401 as const };
  const prismaModule = await import("@/lib/prisma");
  const prisma = prismaModule.default;
  if (!prisma) return { error: "Database not available", status: 500 as const };
  const u = await prisma.user.findUnique({ where: { id: session.id }, select: { pipelineAccess: true } });
  if (!u?.pipelineAccess) return { error: "Forbidden", status: 403 as const };
  return { session, prisma };
}


export async function GET(request: NextRequest) {
  const g = await gate();
  if ("error" in g) return NextResponse.json({ error: g.error }, { status: g.status });
  const { prisma } = g;

  // Dedup/triangulation check — does this company already exist as a lead,
  // a customer, or a quote? Used before adding to avoid double-entry.
  const check = request.nextUrl.searchParams.get("check");
  if (check) {
    const q = check.trim();
    if (q.length < 2) return NextResponse.json({ leads: [], companies: [], quotes: [] });
    // Loose match (Benjy 11/18): ignores punctuation and Inc/LLC/Corp.
    return NextResponse.json(await similarRecords(prisma, q));
  }

  // Explicit column list to cut Neon egress (Benjy 8/11 — the free-tier 5 GB
  // transfer cap was blown). The full row was ~2.8 KB each × 357 leads ≈ 1 MB
  // per pipeline load, and it reloads often. commentary alone was 303 KB and
  // is no longer read: the view doesn't use it and the UI shows the note
  // timeline instead. Dropping commentary + the agent-internal blobs
  // (emailAlternates, agentDraft, agentQuote, conv ids, tokens) takes the
  // payload down ~75%. intakeRaw is selected only because the lead-type
  // derivation needs it, then stripped from the response below.
  try { await ensureCustomerCards(prisma); } catch (e) { console.error("[Godzilla] customer cards sync failed", e); }
  try { await linkCustomerCards(prisma); } catch (e) { console.error("[Godzilla] customer card link failed", e); }
  const rows = await prisma.lead.findMany({
    // Always A-Z by company (Benjy + Simon 10/21): ordering by activity
    // reshuffled the list every day, so cold callers lost their place.
    orderBy: [{ companyName: "asc" }],
    select: {
      id: true, companyName: true, endMarket: true, productCategory: true, website: true,
      city: true, state: true, contactName: true, contactTitle: true, contactEmail: true,
      contactName2: true, contactEmail2: true, contactPhone: true, lastInteraction: true,
      priority: true, stage: true, pipelineStage: true, ownerName: true, volume: true, numbers: true,
      companyId: true, agentHold: true, followUpAt: true, followUpNote: true, followUpDoneAt: true,
      outreachStatus: true, outreachNextAt: true, outreachTo: true, outreachEmailed: true, outreachLog: true,
      agentStatus: true, agentNextAt: true, agentLog: true, leadTypeOverride: true, originOverride: true,
      source: true, intakeRaw: true, updatedAt: true, createdAt: true, tier: true, tags: true,
      nextTask: true, nextTaskKind: true, nextTaskBasis: true, nextTaskAt: true,
      summary: true, summaryAt: true, summaryNotes: true,
      profileFit: true, profileStatus: true, verifyVerdict: true, //the full Company profile loads when a lead is opened
      // Newest note rides along so the row previews the current note.
      notes: { orderBy: { createdAt: "desc" as const }, take: 1, select: { body: true, authorName: true, createdAt: true } },
      contacts: { orderBy: { sort: "asc" as const }, select: { id: true, name: true, title: true, email: true, phone: true, emailCandidates: true, phoneCandidates: true, phoneConfirmedAt: true, phoneConfirmedBy: true, sort: true } },
    },
  });
  // Presentation layer computed SERVER-SIDE (Benjy 8/2) so the UI never has to
  // re-derive it and every screen agrees. See src/lib/lead-view.ts.
  const now = new Date();
  // ASI accounts (Benjy 11/24/26): badge on the linked customer.
  const asiIds = new Set((await prisma.company.findMany({ where: { asiAccount: true }, select: { id: true } })).map((c: any) => c.id));
  // Customers Denise archived (inactive / out of business) drop off the Existing
  // customers tab; cards a person made by hand stay put.
  const archivedIds = new Set((await prisma.company.findMany({ where: { isActive: false }, select: { id: true } })).map((c: any) => c.id));
  const leads = rows.filter((l: any) => !(l.source === "customer_list" && l.companyId && archivedIds.has(l.companyId))).map((l) => ({
    ...l,
    asi: !!l.companyId && asiIds.has(l.companyId),
    notes: undefined,
    flex: isFlexFamily(l),        // pouch/label/bag lead: "Price it on FlexPack" button (Benjy 12/13/26)
    flexQuoted: /Priced on FlexPack and emailed to|Requote priced|Flexible quote approved and sent|Flexible quote sent automatically/.test(l.agentLog || ""), // a rep already priced it: "Requote" button (Benjy 12/23/26)
    agentLog: undefined, // only used for the flag above
    intakeRaw: undefined, // used above for type derivation; never sent to the client
    lastNote: l.notes?.[0]
      ? { body: (l.notes[0].body || "").slice(0, 280), authorName: l.notes[0].authorName, createdAt: l.notes[0].createdAt }
      : null,
    mode: leadMode(l),            // ai | needs_you | human | idle
    stageLabel: leadStage(l),     // plain-English stage
    leadType: leadType(l),        // google_ad | website | mailercity | cold | referral | manual
    region: leadRegion(l),        // Tampa Bay | Central FL | ... | Out of state | Unknown
    origin: leadOrigin(l),        // inbound | prospecting — which side of the wall (Benjy 8/7)
    stalled: isStalled(l, now),   // no future clock AND untouched 3+ days
  }));
  return NextResponse.json({ leads });
}

export async function POST(request: NextRequest) {
  const g = await gate();
  if ("error" in g) return NextResponse.json({ error: g.error }, { status: g.status });
  const { prisma, session } = g;
  // Edits flushed as the user leaves the page — same write path as PUT.
  if (request.nextUrl.searchParams.get("beacon") === "1") {
    return updateLead(prisma, await request.json());
  }
  const body = await request.json();
  if (!body.companyName) return NextResponse.json({ error: "Company name required" }, { status: 400 });
  // Geography is mandatory on NEW leads (Benjy 8/2) — the pipeline is filtered
  // and routed by region, so a lead with no city/state is unusable. Editing an
  // existing lead (PUT) is deliberately unaffected.
  const city = typeof body.city === "string" ? body.city.trim() : "";
  const state = typeof body.state === "string" ? body.state.trim().toUpperCase() : "";
  if (!city || !state) {
    return NextResponse.json({ error: "City and state are required on a new lead — we filter and route the pipeline by geography." }, { status: 400 });
  }
  // Archived (out of business) customer? Say so (Benjy 11/18).
  const archivedCo: any = await findCompanyByName(prisma, body.companyName);
  if (archivedCo && archivedCo.isActive === false && !body.allowDuplicate) return NextResponse.json({ error: archivedMessage(archivedCo), code: "duplicate", archived: true }, { status: 409 });
  // Same company already in the funnel? Stop and say so, unless they confirm (Benjy 11/18).
  if (!body.allowDuplicate) {
    const target = normCompany(body.companyName);
    const twins = (await prisma.lead.findMany({ where: { companyName: { contains: keyWord(body.companyName), mode: "insensitive" } }, select: { companyName: true, pipelineStage: true, ownerName: true }, take: 100 }))
      .filter((l: any) => normCompany(l.companyName) === target);
    if (twins.length) {
      const t = twins[0];
      return NextResponse.json({ error: `${t.companyName} is already in the funnel (${String(t.pipelineStage).toLowerCase()}${t.ownerName ? `, ${t.ownerName}` : ""}).`, code: "duplicate" }, { status: 409 });
    }
  }
  const lead = await prisma.lead.create({
    data: {
      companyName: body.companyName,
      endMarket: body.endMarket || null,
      productCategory: body.productCategory || null,
      website: body.website || null,
      city,
      state,
      contactName: body.contactName || null,
      contactTitle: body.contactTitle || null,
      contactEmail: body.contactEmail || null,
      contactPhone: body.contactPhone || null,
      priority: body.priority ? Number(body.priority) : null,
      // Shimmie 9/24: every new prospecting lead starts as New Lead (Not contacted).
      stage: body.stage || (body.originOverride === "inbound" ? null : "New Lead (Not contacted)"),
      pipelineStage: body.pipelineStage || "LEAD",
      // Added from the Inbound tab -> it is an inbound lead, not a prospect
      ...(body.originOverride === "inbound" ? { originOverride: "inbound", source: "inbound" } : {}),
      ownerName: body.ownerName || null,
      volume: body.volume || null,
      commentary: body.commentary || null,
      lastInteraction: body.lastInteraction ? new Date(body.lastInteraction) : null,
      createdBy: session.id,
    },
  });
  if (lead.pipelineStage === "CUSTOMER") {
    try { await linkLeadToCompany(prisma, lead); } catch (e) { console.error("link customer failed", e); }
  }
  return NextResponse.json({ lead });
}

export async function PUT(request: NextRequest) {
  const g = await gate();
  if ("error" in g) return NextResponse.json({ error: g.error }, { status: g.status });
  const body = await request.json();
  if (typeof body?.markSpam === "boolean") return markSpam(g.prisma, body.id, body.markSpam, g.session.name || g.session.email || "someone");
  return updateLead(g.prisma, body);
}

// "Mark as spam" button (Benjy 12/7/26, the Sun Coast Roofers Supply case: four
// fake form leads from one address). Spam = Lost + stage "Spam" + agent blocked,
// so Jessica never chases or answers it. Every other non-customer lead from the
// same email address goes with it, and intake files future forms from that
// address as spam (see /api/intake). "Not spam" reopens the lead clicked and
// clears the address (its other leads stay in Lost, relabeled).
async function markSpam(prisma: any, id: string, spam: boolean, by: string) {
  if (!id) return NextResponse.json({ error: "ID required" }, { status: 400 });
  const lead = await prisma.lead.findUnique({ where: { id }, select: { id: true, contactEmail: true, pipelineStage: true } });
  if (!lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  if (lead.pipelineStage === "CUSTOMER") return NextResponse.json({ error: "This is a customer. Customers can't be marked as spam." }, { status: 400 });
  const day = new Date().toLocaleDateString("en-US", { month: "numeric", day: "numeric", year: "numeric", timeZone: "America/New_York" });

  if (!spam) {
    // The address is cleared: its other spam leads stay in Lost but lose the
    // "Spam" label, so intake stops filing this sender's forms as spam.
    const em = String(lead.contactEmail || "").trim();
    if (em) await prisma.lead.updateMany({ where: { id: { not: id }, contactEmail: { equals: em, mode: "insensitive" }, stage: "Spam" }, data: { stage: "Not spam (was marked spam)" } });
    const cur = await prisma.lead.findUnique({ where: { id }, select: { commentary: true } });
    const updated = await prisma.lead.update({ where: { id }, data: {
      pipelineStage: "LEAD", stage: "Reopened - not spam", agentStatus: "owner_handling", agentNextAt: null, agentHold: true,
      commentary: `[Not spam] Reopened by ${by} ${day}. Jessica stays off it; a person follows up.\n${cur?.commentary || ""}`.slice(0, 8000),
    } });
    return NextResponse.json({ lead: updated, ids: [id] });
  }

  const email = String(lead.contactEmail || "").trim().toLowerCase();
  const targets = email
    ? await prisma.lead.findMany({ where: { contactEmail: { equals: email, mode: "insensitive" }, pipelineStage: { not: "CUSTOMER" } }, select: { id: true, commentary: true, outreachStatus: true } })
    : await prisma.lead.findMany({ where: { id }, select: { id: true, commentary: true, outreachStatus: true } });
  for (const t of targets) {
    await prisma.lead.update({ where: { id: t.id }, data: {
      pipelineStage: "LOST", stage: "Spam", agentStatus: "blocked", agentNextAt: null, agentHold: true, outreachNextAt: null,
      ...(t.outreachStatus && !["unsubscribed", "bounced"].includes(t.outreachStatus) ? { outreachStatus: "done" } : {}),
      commentary: `[Spam] Marked as spam by ${by} ${day}. Jessica will not contact or answer them.\n${t.commentary || ""}`.slice(0, 8000),
    } });
  }
  return NextResponse.json({ ok: true, ids: targets.map((t: any) => t.id) });
}

// Shared by PUT and by the page-unload beacon (navigator.sendBeacon can only
// issue a POST, so pending edits arrive at POST /api/leads?beacon=1).
async function updateLead(prisma: any, body: any) {
  if (!body.id) return NextResponse.json({ error: "ID required" }, { status: 400 });

  // Convert → create/link a real Godzilla customer, move to CUSTOMER stage.
  if (body.convert) {
    const lead = await prisma.lead.findUnique({ where: { id: body.id } });
    if (!lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    const co: any = lead.companyId ? await prisma.company.findUnique({ where: { id: lead.companyId }, select: { name: true, isActive: true, archivedReason: true, archivedBy: true, archivedAt: true } }) : await findCompanyByName(prisma, lead.companyName);
    if (co && co.isActive === false) return NextResponse.json({ error: archivedMessage(co), archived: true }, { status: 409 });
    // Link (or create) the customer record; files carry over (Benjy 8/5, 11/18).
    const companyId = await linkLeadToCompany(prisma, lead);
    const updated = await prisma.lead.update({ where: { id: body.id }, data: { pipelineStage: "CUSTOMER", companyId } });
    return NextResponse.json({ lead: updated, companyId });
  }

  // Shimmie 9/24: enriching a New Lead (contacts, website, volume...) means
  // the rep is working it, so the sub-status has to move first. Stage, owner,
  // follow-up and tab moves are always allowed.
  {
    const { newLeadBlock, ENRICH_FIELDS } = await import("@/lib/lead-gate");
    const touched = ENRICH_FIELDS.filter((k) => k in body);
    if (touched.length && !("stage" in body)) {
      const blocked = await newLeadBlock(prisma, body.id);
      if (blocked) return NextResponse.json({ error: blocked, field: touched[0], code: "new_lead" }, { status: 400 });
    }
  }
  // A lead can be renamed but never un-named (the column is required).
  if ("companyName" in body && !String(body.companyName || "").trim()) {
    return NextResponse.json({ error: "Company name can't be blank", field: "companyName" }, { status: 400 });
  }
  if ("tier" in body) { const t = body.tier === null || body.tier === "" ? null : Number(body.tier); if (t !== null && ![1, 2, 3].includes(t)) return NextResponse.json({ error: "Tier is 1, 2 or 3", field: "tier" }, { status: 400 }); }
  // Inline field updates (dropdowns, text, stage move).
  const data: any = {};
  for (const k of ["companyName", "endMarket", "productCategory", "website", "city", "state", "contactName", "contactTitle", "contactEmail", "contactName2", "contactEmail2", "contactPhone", "stage", "pipelineStage", "ownerName", "volume", "numbers", "commentary", "leadTypeOverride", "originOverride"]) {
    if (k in body) data[k] = body[k] || null;
  }
  if ("tier" in body) data.tier = body.tier === null || body.tier === "" ? null : Number(body.tier);
  if ("tags" in body) data.tags = body.tags ? String(body.tags).slice(0, 200) : null;
  // Same checks the UI runs, enforced server-side so a bad value can't arrive
  // by another path (Shimmie 8/6). Rejected outright rather than stored dirty:
  // a phone number in contactEmail silently disables outbound on that lead.
  for (const f of VALIDATED_FIELDS) {
    if (!(f in data)) continue;
    const problem = validateField(f as FieldName, data[f] || "");
    if (problem) return NextResponse.json({ error: `${f}: ${problem}`, field: f }, { status: 400 });
    if (data[f]) data[f] = normalizeField(f as FieldName, data[f]);
  }

  // "I've got this" from the pipeline (Benjy 8/6) — a human taking a lead off
  // the daily digest. Only the stand-down is accepted from the UI; the agent's
  // other states are its own to manage.
  if (body.agentStatus === "closed") { data.agentStatus = "closed"; data.agentNextAt = null; }
  // Reassigning an agent-run lead to a HUMAN owner stands the agent down
  // automatically (Benjy 8/25 — Pussers Rum: the lead moved to Shimmie but
  // Jessica kept emailing because nothing told her to stop). Any owner other
  // than Jessica/TBD takes the thread; the agent's live statuses end here.
  if ("ownerName" in data) {
    const newOwner = String(data.ownerName || "").trim().toLowerCase();
    if (newOwner && newOwner !== "jessica" && newOwner !== "tbd") {
      const cur = await prisma.lead.findUnique({ where: { id: body.id }, select: { agentStatus: true, ownerName: true, agentLog: true } });
      const LIVE = ["sales_hold", "awaiting_mary", "flex_review", "decline_pending", "quote_received", "awaiting_customer_info", "info_nudge_1", "sent", "followup_1", "followup_2", "followup_3", "mailercity_qualifying", "awaiting_customer_file"];
      if (cur && LIVE.includes(cur.agentStatus || "") && String(cur.ownerName || "").toLowerCase() !== newOwner) {
        data.agentStatus = "owner_handling";
        data.agentNextAt = null;
        data.agentHold = true;
        if (cur.agentStatus === "sales_hold") data.salesHoldPlan = null; // taken during the sales review
        try {
          const log = JSON.parse(cur.agentLog || "[]");
          log.push({ at: new Date().toISOString(), event: `Agent stood down - lead reassigned to ${data.ownerName}` });
          data.agentLog = JSON.stringify(log);
        } catch { /* log stays as-is */ }
      }
    }
  }
  if ("priority" in body) data.priority = body.priority ? Number(body.priority) : null;
  if ("agentHold" in body) data.agentHold = !!body.agentHold; // outbound "Don't email (agent)" toggle
  if ("lastInteraction" in body) data.lastInteraction = body.lastInteraction ? new Date(body.lastInteraction) : null;
  if ("followUpNote" in body) data.followUpNote = body.followUpNote || null;
  if ("followUpAt" in body) {
    // A bare date from the picker ("2026-09-24") used to become midnight UTC =
    // 8pm the evening before in Florida, so follow-ups showed due a day early
    // (Shimmie 9/23). Anchor date-only values at noon UTC: the same calendar
    // day everywhere from Hawaii to Tel Aviv.
    data.followUpAt = body.followUpAt ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(body.followUpAt)) ? `${body.followUpAt}T12:00:00.000Z` : body.followUpAt) : null;
    data.reminderSentAt = null;     // new/changed date → allow the reminder to fire again
    data.followUpDoneAt = null;     // setting/rescheduling a date reopens the follow-up
  }
  if ("followUpDoneAt" in body) data.followUpDoneAt = body.followUpDoneAt ? new Date(body.followUpDoneAt) : null;

  // Light history: log a completed or (re)scheduled follow-up into Notes so the
  // paper trail survives. Re-read commentary to avoid clobbering a concurrent edit.
  let fuLog: string | null = null;
  if ("followUpDoneAt" in body && body.followUpDoneAt) fuLog = "Follow-up completed";
  else if ("followUpAt" in body && body.followUpAt) fuLog = `Follow-up set for ${new Date(body.followUpAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
  if (fuLog && !("commentary" in body)) {
    const cur = await prisma.lead.findUnique({ where: { id: body.id }, select: { commentary: true } });
    const stamp = new Date().toLocaleDateString("en-US", { month: "numeric", day: "numeric", year: "numeric" });
    data.commentary = `${(cur?.commentary || "").trim()}\n[Follow-up] ${fuLog} ${stamp}`.trim().slice(0, 8000);
  }
  // Closing a lead (Lost / Customer) stops all automation — no clocks, no
  // digest entries, no chasing. The stage move IS the close-out action
  // (Benjy 8/3: "just want to make sure we close this out correctly").
  if (data.pipelineStage === "LOST" || data.pipelineStage === "CUSTOMER") {
    const cur = await prisma.lead.findUnique({ where: { id: body.id }, select: { agentStatus: true, outreachStatus: true } });
    const TERMINAL = ["closed", "declined", "disqualified", "duplicate", "unsubscribed"];
    data.agentNextAt = null;
    data.outreachNextAt = null;
    if (cur?.agentStatus && !TERMINAL.includes(cur.agentStatus)) data.agentStatus = "closed";
    if (cur?.outreachStatus && !["unsubscribed", "bounced"].includes(cur.outreachStatus)) data.outreachStatus = "done";
  }

  if (data.pipelineStage === "CUSTOMER") {
    const cur = await prisma.lead.findUnique({ where: { id: body.id }, select: { companyName: true, companyId: true } });
    const co: any = cur?.companyId ? await prisma.company.findUnique({ where: { id: cur.companyId }, select: { name: true, isActive: true, archivedReason: true, archivedBy: true, archivedAt: true } }) : cur ? await findCompanyByName(prisma, cur.companyName) : null;
    if (co && co.isActive === false) return NextResponse.json({ error: archivedMessage(co), field: "pipelineStage", archived: true }, { status: 409 });
  }
  let updated = await prisma.lead.update({ where: { id: body.id }, data });
  // Moving a lead to Customers links it to the customer record jobs and
  // invoices use, so the company is one record everywhere (Benjy 11/18).
  if (data.pipelineStage === "CUSTOMER" && !updated.companyId) {
    try { const companyId = await linkLeadToCompany(prisma, updated); updated = { ...updated, companyId }; } catch (e) { console.error("link customer failed", e); }
  }
  return NextResponse.json({ lead: updated });
}

export async function DELETE(request: NextRequest) {
  const g = await gate();
  if ("error" in g) return NextResponse.json({ error: g.error }, { status: g.status });
  const { prisma } = g;
  const id = request.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "ID required" }, { status: 400 });
  await prisma.lead.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
