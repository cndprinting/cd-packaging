import { NextRequest, NextResponse } from "next/server";
import { nextJobNumber } from "@/lib/job-number";
import { repScope, jobWhere } from "@/lib/rep-scope";
import { getSession } from "@/lib/session";
import { DEFAULT_TERMS, JOBS_LIVE_SINCE, TERMS, TERMS_SET_ROLES, draftDepositInvoice, setCustomerTerms, tellAccounting } from "@/lib/press-gate";
import { isDigitalJob, proofsDone } from "@/lib/proofs";
import { ROUTE_PRESSES, ROUTE_ROLES, ROUTE_STATUSES, STATUS_ROLES, finishingTags } from "@/lib/routing";
import { isLiveUser, isTestJob, isTester, tSubj } from "@/lib/test-mode";
import { IS_FM_HISTORY, NOT_FM_HISTORY, isFmHistory } from "@/lib/fm-history";
import { ticketViewOnly, VIEW_ONLY_ERROR } from "@/lib/ticket-access";

// Jobs page tabs use Darrin's FileMaker WIP statuses (11/20): New until he
// routes it, then the status he sets. Packed counts as COMP, shipped as DEL.
const DONE = ["SHIPPED", "DELIVERED", "INVOICED"];
const PRESS_ON = ["SCHEDULED", "PRINTING", "COATING_FINISHING", "DIE_CUTTING", "GLUING_FOLDING", "QA"];
const STEP_LABEL: Record<string, string> = { SCHEDULED: "Scheduled for press", PRINTING: "Printing", COATING_FINISHING: "Coating / finishing", DIE_CUTTING: "Die cutting", GLUING_FOLDING: "Gluing / folding", QA: "QA" };
function tabFor(j: any) {
  if (DONE.includes(j.status)) return "DEL";
  if (j.status === "PACKED") return "COMP";
  if (!j.routeStatus) return "new";
  return j.routeStatus;
}
/** One plain line: what this job is waiting on right now. */
function waitingFor(j: any, press: { cleared: boolean; waitingOn: string[] } | null, pdf: any, hard: any) {
  if (isFmHistory(j)) return "DEL"; // Darrin's word for a delivered job (Benjy 12/2/26)
  if (DONE.includes(j.status)) return j.status === "INVOICED" ? "Invoiced" : j.status === "DELIVERED" ? "Delivered" : "Shipped";
  if (j.status === "PACKED") return "Shipping";
  if (PRESS_ON.includes(j.status)) return STEP_LABEL[j.status];
  if (j.createdAt < JOBS_LIVE_SINCE) return "";
  // 12/4/26: pre-press is the CSR's; one step, the proof approval the CSR ticks.
  if (press && !press.cleared && press.waitingOn.includes("proof")) return j.artworkStatus === "coming" || j.artworkStatus === "design" ? "Artwork, then proof (CSR)" : "Proof approval (CSR)";
  if (press && !press.cleared) return press.waitingOn.filter((w) => w !== "proof").map((w) => w[0].toUpperCase() + w.slice(1)).join(" + ") || "Press";
  if (!j.routedAt) return "Darrin to route";
  return "Ready for press";
}

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session || session.role === "CUSTOMER" || session.role === "VENDOR") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const prisma = (await import("@/lib/prisma")).default;
    if (!prisma) return NextResponse.json({ jobs: [], source: "empty" });

    // The live team (accounting, shipping) never sees TEST jobs.
    const sc = await repScope(prisma, session);
    const history = req.nextUrl.searchParams.get("history") === "1";
    // Cancelled tickets are archived, never deleted (Suzanne 12/4/26): off the working
    // list; ?archived=1 lists only them.
    const archived = req.nextUrl.searchParams.get("archived") === "1";
    const historyCount = history ? 0 : await prisma.job.count({ where: { ...jobWhere(sc), ...IS_FM_HISTORY } }).catch(() => 0);
    const archivedCount = archived ? 0 : await prisma.job.count({ where: { ...(isLiveUser(session) ? { isTest: false } : {}), ...jobWhere(sc), archivedAt: { not: null } } }).catch(() => 0);
    const jobs = await prisma.job.findMany({
      // 2026 FileMaker history stays off the working list; ?history=1 returns only that (Benjy 12/2/26).
      where: { ...(isLiveUser(session) ? { isTest: false } : {}), ...jobWhere(sc), archivedAt: archived ? { not: null } : null, AND: [history || archived ? (archived ? {} : IS_FM_HISTORY) : NOT_FM_HISTORY] },
      include: { order: { include: { company: true } }, csr: true, salesRep: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    });

    // Press gate at a glance for live jobs (Benjy 11/17): proof approved + deposit in.
    const liveIds = history ? [] : jobs.filter((j) => j.createdAt >= JOBS_LIVE_SINCE).map((j) => j.id);
    const [invs, proofs] = liveIds.length ? await Promise.all([
      prisma.invoice.findMany({ where: { jobId: { in: liveIds }, status: { notIn: ["cancelled"] } }, select: { jobId: true, status: true, depositPaid: true, total: true, paidAmount: true } }),
      prisma.proof.findMany({ where: { jobId: { in: liveIds }, status: "APPROVED" }, select: { jobId: true, kind: true } }),
    ]) : [[], []];
    // Proofing is done with the final proof: the hard proof, or the PDF on PDF-only jobs (Mike 11/19).
    const approved = new Set(jobs.filter((j: any) => proofsDone(j, (proofs as any[]).filter((p) => p.jobId === j.id))).map((j: any) => j.id));
    // Latest proof per live job, for the "Waiting on" column (Benjy 11/18).
    const latestProofs = liveIds.length ? await prisma.proof.findMany({ where: { jobId: { in: liveIds } }, orderBy: { version: "desc" }, select: { jobId: true, status: true, sentToCustomerAt: true, kind: true } }) : [];
    const proofOf = (id: string, kind: string) => (latestProofs as any[]).find((p) => p.jobId === id && (p.kind || "pdf") === kind) || null;
    // Status board (Mike 11/23/26): paper / die purchase lines and each job's last activity.
    const flags: any[] = liveIds.length ? await prisma.purchaseFlag.findMany({ where: { jobId: { in: liveIds }, category: { in: ["paper", "cutting_die"] } }, select: { jobId: true, category: true, status: true } }) : [];
    const orderIds = history ? [] : jobs.filter((j) => j.createdAt >= JOBS_LIVE_SINCE).map((j) => j.orderId);
    const acts: any[] = orderIds.length ? await (prisma as any).activityLog.groupBy({ by: ["orderId"], where: { orderId: { in: orderIds } }, _max: { createdAt: true } }).catch(() => []) : [];
    const lastAct = new Map(acts.map((a: any) => [a.orderId, a._max?.createdAt || null]));
    const flagStep = (jobId: string, cat: string) => {
      const mine = flags.filter((f) => f.jobId === jobId && f.category === cat).map((f) => String(f.status || "").toLowerCase());
      if (!mine.length) return "d";
      return mine.every((s) => s === "received") ? "y" : mine.some((s) => s === "ordered" || s === "received") ? "w" : "n";
    };

    const formatted = jobs.map((j: any) => {
      let press: { cleared: boolean; waitingOn: string[] } | null = null;
      let pay: { label: string; tone: string } | null = null;
      if (j.createdAt >= JOBS_LIVE_SINCE && !isFmHistory(j)) {
        const terms = j.paymentTerms || DEFAULT_TERMS;
        const mine = (invs as any[]).filter((i) => i.jobId === j.id && i.status !== "draft");
        const needs = terms === "deposit50" || terms === "prepaid";
        const paid = !needs ? true : terms === "prepaid" ? mine.length > 0 && mine.every((i) => i.status === "paid" || i.total - (i.paidAmount || 0) <= 0.01) : mine.some((i) => i.depositPaid || i.status === "paid" || i.status === "deposit_paid");
        const waitingOn = [...(approved.has(j.id) ? [] : ["proof"]), ...(paid ? [] : [terms === "prepaid" ? "payment" : "deposit"])];
        press = { cleared: !!j.pressOverride || waitingOn.length === 0, waitingOn };
        // What the CSR and Shayla need to see before it ships (Kelsey 11/20).
        const bal = mine.reduce((t: number, i: any) => t + Math.max(0, (i.total || 0) - (i.paidAmount || 0)), 0);
        const allPaid = mine.length > 0 && bal <= 0.01;
        pay = allPaid ? { label: "Paid", tone: "ok" }
          : terms === "cod" ? { label: "COD", tone: "warn" }
          : terms === "prepaid" ? { label: "Prepay due", tone: "warn" }
          : terms === "deposit50" ? (paid ? { label: mine.length && bal > 0.01 ? "Deposit paid, balance due" : "Deposit paid", tone: "ok" } : { label: "Deposit due", tone: "warn" })
          : { label: mine.length ? `Net 30, $${Math.round(bal).toLocaleString()} open` : "Net 30", tone: "neutral" };
      }
      // y = done, w = in progress, n = not yet, d = not needed
      let board: Record<string, string | null> | null = null;
      if (j.createdAt >= JOBS_LIVE_SINCE && !isFmHistory(j)) {
        const shipped = DONE.includes(j.status);
        const dieOnHand = j.dieNumber && !/new/i.test(String(j.dieNumber));
        board = {
          // 12/4/26 (Carrie): Art in, Preflight, PDF proof and Hard proof became one column.
          proof: isDigitalJob(j) ? "d" : approved.has(j.id) ? "y" : "n", // digital has no proof step (Carrie 12/15/26)
          paper: j.paperSource === "on_hand" && flagStep(j.id, "paper") !== "y" ? "y" : flagStep(j.id, "paper"),
          die: j.productType === "COMMERCIAL_PRINT" && flagStep(j.id, "cutting_die") === "d" ? "d" : dieOnHand ? "y" : flagStep(j.id, "cutting_die"),
          deposit: !press ? null : !["deposit50", "prepaid"].includes(j.paymentTerms || DEFAULT_TERMS) ? "d" : press.waitingOn.some((w) => w === "deposit" || w === "payment") ? "n" : "y",
          press: (ROUTE_PRESSES.find(([k]) => k === j.pressAssignment)?.[1] || j.pressAssignment || "").replace(/ \(\d+\)$/, "") || null,
          shipped: shipped ? "y" : j.status === "PACKED" ? "w" : "n",
          last: lastAct.get(j.orderId) ? new Date(lastAct.get(j.orderId)).toISOString() : null,
        };
      }
      return {
        board,
        id: j.id, jobNumber: j.jobNumber, orderId: j.orderId, orderNumber: j.order.orderNumber, name: j.name, description: j.description,
        companyId: j.order.companyId, companyName: j.order.company.name, status: j.status, priority: j.priority, quantity: j.quantity,
        archivedAt: j.archivedAt ? j.archivedAt.toISOString() : null, archivedReason: j.archivedReason || null,
        dueDate: j.dueDate?.toISOString().split("T")[0] || "", csrName: j.csr?.name ?? "", salesRepName: j.salesRep?.name || j.repName || "",
        productionOwnerName: "", updatedAt: j.updatedAt?.toISOString() ?? "",
        isLate: j.dueDate ? j.dueDate < new Date() && !["SHIPPED", "DELIVERED", "INVOICED"].includes(j.status) : false,
        isBlocked: false, paymentTerms: j.paymentTerms || null, press,
        productType: j.productType, pay, isTest: isTestJob(j), routeStatus: j.routeStatus || null, pressAssignment: j.pressAssignment || null, routed: !!j.routedAt,
        history: isFmHistory(j), entered: (j.enteredDate || j.createdAt)?.toISOString().split("T")[0] || "", price: isFmHistory(j) ? j.quotedPrice ?? null : undefined,
        // Darrin's FileMaker status report (12/14/26): Notes, Schedule notes and finishing on the list.
        routeNote: j.routeNote || null, pressNotes: j.pressNotes || null, finishing: finishingTags(j),
        test: (j.createdAt < JOBS_LIVE_SINCE && j.source !== "filemaker") || /^QA-/i.test(j.jobNumber || ""), tab: tabFor(j), waitingOn: waitingFor(j, press, proofOf(j.id, "pdf"), proofOf(j.id, "hard")),
      };
    });
    // Darrin edits Status + Press right on the list, like his FileMaker WIP screen (11/20).
    const wip = STATUS_ROLES.includes(session.role) ? { statuses: ROUTE_STATUSES, presses: ROUTE_PRESSES, canPress: ROUTE_ROLES.includes(session.role) } : null;
    return NextResponse.json({ jobs: formatted, wip, testMode: isTester(session), historyCount, archivedCount, source: "database" });
  } catch (error) {
    console.error("Jobs GET error:", error);
    return NextResponse.json({ jobs: [], source: "empty" });
  }
}


// Create a job (Benjy 11/17). The customer comes from the Customers list (no
// retyped names), or a new customer is set up from the billing info. The CSR may
// keep the FileMaker job # while both systems run side by side. Entering the job
// drafts its deposit invoice for accounting automatically.
export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (session.role === "CUSTOMER" || session.role === "VENDOR") return NextResponse.json({ error: "Customers cannot create jobs" }, { status: 403 });
    const prisma = (await import("@/lib/prisma")).default;
    if (!prisma) return NextResponse.json({ error: "Database not configured" }, { status: 500 });
    if (await ticketViewOnly(prisma, session)) return NextResponse.json({ error: VIEW_ONLY_ERROR }, { status: 403 });
    const b = await request.json();
    const t = (v: unknown, max = 500) => (v === null || v === undefined ? "" : String(v).trim().slice(0, max));

    const name = t(b.name, 200), quantity = parseInt(b.quantity);
    if (!name || !(quantity > 0)) return NextResponse.json({ error: "Job name and quantity are required" }, { status: 400 });
    let terms: string = TERMS[b.paymentTerms] ? b.paymentTerms : "";

    // December test mode: a tester's jobs (and any customer they set up) are TEST ones.
    const testing = isTester(session);
    // Customer: picked from the list, or a new one set up now.
    let companyId: string | null = b.companyId ? String(b.companyId) : null;
    if (companyId) {
      if (!(await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } }))) return NextResponse.json({ error: "Customer record not found" }, { status: 400 });
    } else if (b.newCustomer?.name) {
      const nc = b.newCustomer;
      const cname = t(nc.name, 200);
      const slug = cname.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
      const { findCompanyByName, archivedMessage } = await import("@/lib/lead-company");
      const same: any = await findCompanyByName(prisma, cname);
      if (same && same.isActive === false) return NextResponse.json({ error: archivedMessage(same), archived: true, existingId: same.id }, { status: 409 });
      const dupe = same || await prisma.company.findFirst({ where: { OR: [{ slug }, { name: { equals: cname, mode: "insensitive" } }] }, select: { id: true, name: true } });
      if (dupe) return NextResponse.json({ error: `"${dupe.name}" is already in Customers. Pick it from the list instead.`, existingId: dupe.id }, { status: 409 });
      const lines = t(nc.address, 500).split(/\n/).map((s) => s.trim()).filter(Boolean);
      const last = lines.length > 1 ? lines[lines.length - 1] : "";
      const m = last.match(/^(.*?),\s*([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/);
      const co = await prisma.company.create({ data: {
        name: cname, slug, type: "customer", phone: t(nc.phone, 40) || null, isTest: testing,
        address: m ? lines.slice(0, -1).join(", ") : lines.join(", ") || null, city: m ? m[1] : null, state: m ? m[2].toUpperCase() : null, zip: m ? m[3] : null,
        contacts: nc.contact ? { create: [{ name: t(nc.contact, 120), email: t(nc.email, 200).toLowerCase() || null, phone: t(nc.phone, 40) || null, title: "Billing", isPrimary: true }] } : undefined,
      } });
      companyId = co.id;
    } else return NextResponse.json({ error: "Pick the customer from the Customers list" }, { status: 400 });

    // Terms (Benjy 11/18): the customer's terms on file unless the CSR set them
    // for this job. Nothing on file and nothing picked: 50% down.
    const onFile = (await prisma.company.findUnique({ where: { id: companyId }, select: { paymentTerms: true, name: true } }) as any);
    const canSetTerms = TERMS_SET_ROLES.includes(session.role);
    if (!canSetTerms) terms = "";
    if (!terms) terms = onFile?.paymentTerms || DEFAULT_TERMS;

    // Job number: the FileMaker number if the CSR typed one (side-by-side test), else the next one.
    let jobNumber = t(b.jobNumber, 40).toUpperCase();
    if (jobNumber) {
      if (await prisma.job.findUnique({ where: { jobNumber }, select: { id: true } })) return NextResponse.json({ error: `Job ${jobNumber} already exists` }, { status: 409 });
    } else jobNumber = await nextJobNumber(prisma, { digital: !!b.digital }); // 2027 on: FileMaker-style number, "-D" when the CSR ticks digital

    const orderCount = await prisma.order.count();
    const order = await prisma.order.create({ data: {
      orderNumber: `ORD-${String(orderCount + 20000).padStart(5, "0")}-${Date.now().toString(36).slice(-3).toUpperCase()}`,
      companyId, status: "ARTWORK_RECEIVED", priority: b.priority || "NORMAL", poNumber: t(b.customerPO, 60) || null,
      dueDate: b.dueDate ? new Date(b.dueDate) : undefined,
    } });
    const salesRep = b.salesRepId ? await prisma.user.findUnique({ where: { id: String(b.salesRepId) }, select: { id: true, name: true } }) : null;
    const job = await prisma.job.create({
      data: {
        jobNumber, orderId: order.id, name, description: t(b.description, 2000) || null, estimateSpecs: t(b.estimateSpecs, 4000) || null, // Carrie 12/1: description is just the piece name; the estimate text is kept here (not printed)
        status: "ARTWORK_RECEIVED", priority: b.priority || "NORMAL", quantity,
        dueDate: b.dueDate ? new Date(b.dueDate) : null,
        productType: ["COMMERCIAL_PRINT", "FLEXIBLE_PACKAGING"].includes(b.productType) ? b.productType : "FOLDING_CARTON",   // flexible: pouches and labels, e.g. paid website orders (11/23/26)
        estimatedHours: b.estimatedHours ? parseFloat(b.estimatedHours) || null : null,
        estimateNumber: t(b.estimateNumber, 60) || null, customerPO: t(b.customerPO, 60) || null,
        quotedPrice: Number(b.quotedPrice) > 0 ? Math.round(Number(b.quotedPrice) * 100) / 100 : null,
        salesRepId: salesRep?.id || null, repName: salesRep?.name || null, csrId: session.role === "CSR" ? session.id : null,
        contactName: t(b.contactName, 120) || null, deliveryTo: t(b.deliveryTo, 500) || null,
        generalNotes: t(b.generalNotes, 4000) || null, enteredDate: new Date(), pressCheck: !!b.pressCheck,
        paymentTerms: terms, artworkStatus: ["ready", "coming", "design", "reprint", "reprint_changes"].includes(b.artworkStatus) ? b.artworkStatus : null,
        jobType: b.artworkStatus === "reprint" ? "EXACT_REPRINT" : b.artworkStatus === "reprint_changes" ? "REPRINT_WITH_CHANGES" : "NEW_ORDER", handoffId: b.handoffId || null,
        hardProof: ["customer", "internal", "none"].includes(b.hardProof) ? b.hardProof : null,
        // Digital jobs go straight to DIG; only Komori jobs wait in PRE (Carrie 12/15/26). Still on Darrin's to-route list.
        routeStatus: b.digital || /-D$/i.test(jobNumber) ? "DIG" : null,
        isTest: testing,
      } as any,
      include: { order: { include: { company: true } } },
    });

    await prisma.activityLog.create({ data: { orderId: order.id, userId: session.id, action: "JOB_CREATED", details: `Created job ${jobNumber}: ${name}` } }).catch(() => {});
    // Link the accepted estimate (Denise 12/4/26), with what was read off the estimate PDF.
    if (t(b.estimateNumber, 60)) {
      let read: unknown = b.estimateRead ?? null;
      if (!read && b.handoffId) {
        const h = await prisma.jobHandoff.findUnique({ where: { id: String(b.handoffId) }, select: { estimateRead: true } }).catch(() => null);
        try { read = h?.estimateRead ? JSON.parse(h.estimateRead) : null; } catch { read = null; }
      }
      const { linkEstimate } = await import("@/lib/estimates");
      await linkEstimate(prisma, job.id, b.estimateNumber, { quantity, price: Number(b.quotedPrice) > 0 ? Number(b.quotedPrice) : null, read, by: session.name }).catch((e) => console.error("estimate link failed", e));
    }
    const autoFlags: any[] = [
      { jobId: job.id, category: "paper", description: `Substrate for ${name} - ${quantity} units`, status: "needed" },
      { jobId: job.id, category: "ink", description: `Process inks for ${name}`, status: "needed" },
    ];
    if (b.productType !== "COMMERCIAL_PRINT") autoFlags.push({ jobId: job.id, category: "cutting_die", description: `Cutting die for ${name}`, status: "needed" });
    await prisma.purchaseFlag.createMany({ data: autoFlags }).catch(() => {});

    // Save the terms to the customer when asked (or when none were on file).
    // TEST jobs never change a customer's terms or email accounting (Denise is live).
    if (testing) { /* terms stay on this TEST job only */ }
    else if (canSetTerms && TERMS[b.paymentTerms] && (b.saveTerms || !onFile?.paymentTerms)) {
      try { await setCustomerTerms(prisma, companyId, terms, { name: session.name, role: session.role, email: session.email }, `while entering job ${jobNumber}`); } catch (e) { console.error("save terms failed", e); }
    } else if (onFile?.paymentTerms && terms !== onFile.paymentTerms && (terms === "net30" || terms === "cod") && !["OWNER", "GM", "ADMIN", "ACCOUNTING"].includes(session.role)) {
      await tellAccounting(prisma, `Job ${jobNumber} entered on ${TERMS[terms]}`, `<p>${session.name} entered job ${jobNumber} for <b>${onFile.name}</b> on <b>${TERMS[terms]}</b>, just for this job. The customer's terms on file are ${TERMS[onFile.paymentTerms]}.</p>`, session.email);
    }

    // Proof type: becomes the customer's default when asked, or when none is on file (Benjy 11/19).
    if (!testing && ["customer", "internal", "none"].includes(b.hardProof) && b.saveProof) await prisma.company.update({ where: { id: companyId }, data: { hardProofDefault: b.hardProof } as any }).catch(() => {});

    // The approved prototype this job came from: link it and carry the die (Benjy 11/18).
    if (b.prototypeId) {
      try {
        const proto = await (prisma as any).prototype.findUnique({ where: { id: String(b.prototypeId) } });
        if (proto) {
          await (prisma as any).prototype.update({ where: { id: proto.id }, data: { jobId: job.id, companyId: proto.companyId || companyId } });
          if (proto.dieNumber && !job.dieNumber) await prisma.job.update({ where: { id: job.id }, data: { dieNumber: proto.dieNumber } as any });
        }
      } catch (e) { console.error("prototype link failed", e); }
    }

    // Close the sales handoff it came from.
    if (b.handoffId) await (prisma as any).jobHandoff.update({ where: { id: String(b.handoffId) }, data: { status: "entered", jobId: job.id, handledByName: session.name, companyId } }).catch(() => {});

    // A paid website order: attach its already-paid invoice to this job first, so the step below finds an
    // invoice on the job and does not draft a deposit invoice on top of it (Benjy 11/23/26).
    if (b.handoffId && !testing) try { const { linkWebOrderInvoice } = await import("@/lib/flex-web-order"); await linkWebOrderInvoice(prisma, String(b.handoffId), { id: job.id, orderId: (job as any).orderId }, companyId); } catch (e) { console.error("web order invoice link failed", e); }

    // Carrie's step 5 without anyone forwarding anything: draft the deposit invoice for accounting.
    let depositInvoice: string | null = null;
    // Shipments Shayla keyed with this job # before the ticket existed get tied to it (Benjy 11/19).
    if (!testing) try { const { linkShipmentsToJob } = await import("@/lib/shipping-server"); await linkShipmentsToJob(prisma, job.id); } catch (e) { console.error("shipment link failed", e); }
    // Darrin gets every new ticket to route (11/18/26).
    try { const { notifyPlantNewJob } = await import("@/lib/routing"); await notifyPlantNewJob(prisma, job.id, { name: session.name, email: session.email }); } catch (e) { console.error("plant notice failed", e); }
    try { const inv = await draftDepositInvoice(prisma, job.id, { byName: session.name, byEmail: session.email, taxExempt: !!b.taxExempt, contactEmail: t(b.billingEmail, 200).toLowerCase() || null }); depositInvoice = inv?.invoiceNumber || null; } catch (e) { console.error("deposit draft failed", e); }

    return NextResponse.json({
      job: {
        id: job.id, jobNumber: job.jobNumber, orderId: job.orderId, orderNumber: order.orderNumber, name: job.name, description: job.description,
        companyId, companyName: job.order.company.name, status: job.status, priority: job.priority, quantity: job.quantity,
        dueDate: job.dueDate?.toISOString().split("T")[0] || "", isLate: false, isBlocked: false, paymentTerms: terms,
        press: { cleared: isDigitalJob(job) && terms !== "deposit50" && terms !== "prepaid", waitingOn: [...(isDigitalJob(job) ? [] : ["proof"]), ...(terms === "deposit50" || terms === "prepaid" ? [terms === "prepaid" ? "payment" : "deposit"] : [])] },
      },
      depositInvoice,
    });
  } catch (error) {
    console.error("Jobs POST error:", error);
    return NextResponse.json({ error: "Failed to create job" }, { status: 500 });
  }
}
