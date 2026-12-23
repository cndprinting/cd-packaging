"use client";

import { useState, useEffect, useMemo, useRef, Fragment } from "react";
import Link from "next/link";
import { TrendingUp, Lock, Loader2, Plus, X, AlertTriangle, Link2, ChevronRight, Bell, Upload } from "lucide-react";
import { AttachmentPanel } from "@/components/attachments/attachment-panel";
import { NotesTimeline } from "@/components/leads/notes-timeline";
import { LeadContacts, type LeadContact } from "@/components/leads/lead-contacts";
import { LeadEmail } from "@/components/leads/lead-email";
import { MyPrototypes, protoWhere, type ProtoLite } from "@/components/prototypes/my-prototypes";
import { DictateButton } from "@/components/leads/dictate";
import { ImportLeads, CompanyProfile, fitBadge } from "@/components/leads/import-leads";
import { LeadVerify, verdictBadge } from "@/components/leads/lead-verify-panel";
import { VERDICTS } from "@/lib/lead-verify-shared";
import { validateField, normalizeField, VALIDATED_FIELDS, type FieldName } from "@/lib/lead-validate";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { US_STATES, REGIONS, TYPE_LABELS, ownerFirstName, type LeadMode, type LeadType, type LeadOrigin, type Region } from "@/lib/lead-view";

type Lead = {
  id: string; companyName: string; endMarket: string | null; productCategory: string | null; asi?: boolean;
  website: string | null; city: string | null; state: string | null; contactName: string | null; contactEmail: string | null; contactName2: string | null; contactEmail2: string | null; contactPhone: string | null;
  contacts?: LeadContact[];
  tier?: number | null;
  tags?: string | null;
  createdAt?: string;
  nextTask?: string | null; nextTaskKind?: string | null; nextTaskBasis?: string | null; nextTaskAt?: string | null;
  summary?: string | null; summaryAt?: string | null; summaryNotes?: number | null;
  profileFit?: string | null; profileStatus?: string | null;
  verifyVerdict?: string | null;
  lastInteraction: string | null; priority: number | null; stage: string | null; pipelineStage: string;
  ownerName: string | null; volume: string | null; numbers: string | null; companyId: string | null; agentHold: boolean;
  flex?: boolean; // pouch/label/bag lead (server-side)
  flexQuoted?: boolean; // a rep already priced it on FlexPack: show Requote
  followUpAt: string | null; followUpNote: string | null; followUpDoneAt: string | null;
  outreachStatus: string | null; outreachNextAt: string | null; outreachTo: string | null; outreachEmailed: string | null; outreachLog: string | null;
  agentStatus: string | null;
  // Derived server-side in GET /api/leads (src/lib/lead-view.ts) — never re-derived here.
  mode: LeadMode; stageLabel: string; leadType: LeadType; region: Region; origin: LeadOrigin; stalled: boolean;
  leadTypeOverride?: string | null;
  lastNote?: { body: string; authorName: string; createdAt: string } | null;
};

// Outbound-agent status → chip label + styling. null status = not yet emailed.
const OUTREACH: Record<string, { label: string; cls: string }> = {
  intro_sent:     { label: "Intro sent",     cls: "bg-blue-50 text-blue-700 border-blue-200" },
  followup_1:     { label: "Follow-up 1",    cls: "bg-blue-50 text-blue-700 border-blue-200" },
  followup_2:     { label: "Follow-up 2",    cls: "bg-blue-50 text-blue-700 border-blue-200" },
  replied:        { label: "Replied",        cls: "bg-green-50 text-green-700 border-green-200" },
  not_interested: { label: "Recheck (6mo)",  cls: "bg-amber-50 text-amber-700 border-amber-200" },
  bounced:        { label: "Bounced - needs email", cls: "bg-red-50 text-red-700 border-red-200" },
  needs_name:     { label: "Needs contact name", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  unsubscribed:   { label: "Do not contact", cls: "bg-gray-200 text-gray-600 border-gray-300" },
  done:           { label: "Sequence done",  cls: "bg-gray-100 text-gray-500 border-gray-200" },
};

// Who is driving this lead right now (Benjy 8/2: "idk what is an agent lead").
// mode is computed server-side; this is purely how it looks.
const MODE_CHIP: Record<Exclude<LeadMode, "idle">, { label: string; cls: string; title: string }> = {
  ai:        { label: "🤖 AI (Jessica)", cls: "bg-blue-50 text-blue-700 border-blue-200", title: "The AI agent is actively working this lead — a clock is running." },
  needs_you: { label: "⏸ Needs you",     cls: "bg-amber-50 text-amber-700 border-amber-200", title: "The agent has stopped and is waiting on a human decision." },
  human:     { label: "👤",              cls: "bg-gray-100 text-gray-600 border-gray-200", title: "A person owns this lead; the agent is not driving it." },
};

const INBOUND_TYPES = new Set<LeadType>(["google_ad", "google_search", "ai_chat", "facebook", "other_site", "website", "mailercity"]);
const TYPE_BADGE: Record<LeadType, string> = {
  google_ad:  "bg-emerald-50 text-emerald-700 border-emerald-200",
  google_search: "bg-emerald-50 text-emerald-700 border-emerald-200",
  ai_chat:    "bg-emerald-50 text-emerald-700 border-emerald-200",
  facebook:   "bg-emerald-50 text-emerald-700 border-emerald-200",
  other_site: "bg-emerald-50 text-emerald-700 border-emerald-200",
  website:    "bg-emerald-50 text-emerald-700 border-emerald-200",
  mailercity: "bg-emerald-50 text-emerald-700 border-emerald-200",
  referral:   "bg-violet-50 text-violet-700 border-violet-200",
  cold:       "bg-slate-100 text-slate-600 border-slate-200",
  tradeshow:  "bg-violet-50 text-violet-700 border-violet-200",
  linkedin:   "bg-violet-50 text-violet-700 border-violet-200",
  customer:   "bg-amber-50 text-amber-700 border-amber-200",
  manual:     "bg-slate-100 text-slate-600 border-slate-200",
};
// Green = they came to us (answer it). Slate = we sourced them (cold call it).
function TypeBadge({ t }: { t: LeadType }) {
  const inbound = INBOUND_TYPES.has(t);
  return (
    <span title={inbound ? "Inbound - this lead contacted us" : t === "referral" ? "Referral" : "We sourced this lead for outreach - cold"}
      className={`mt-0.5 inline-flex w-fit items-center rounded border px-1.5 py-0 text-[10px] ${TYPE_BADGE[t]}`}>
      {inbound ? "↓ " : t === "cold" ? "↑ " : ""}{TYPE_LABELS[t]}
    </span>
  );
}

// An empty Outreach cell should say WHY (Benjy 8/2): queued behind the daily
// send cap is very different from "we have no address for this person".
function OutreachIdle({ l }: { l: Lead }) {
  if (l.agentHold) return <span className="text-xs text-gray-400">Agent skipped</span>;
  if (!l.contactEmail) return <span className="text-xs text-amber-600">No email</span>;
  if (l.leadType === "cold" || l.leadType === "manual") return <span className="text-xs text-blue-600">Queued</span>;
  return <span className="text-gray-300">—</span>;
}

function ModeChip({ l }: { l: Lead }) {
  if (l.mode === "idle") return null;
  const c = MODE_CHIP[l.mode];
  const label = l.mode === "human" ? `👤 ${ownerFirstName(l)}` : c.label;
  return <span title={c.title} className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] whitespace-nowrap ${c.cls}`}>{label}</span>;
}

const MODE_FILTERS: { key: LeadMode | "stalled" | "tocall"; label: string }[] = [
  { key: "ai", label: "🤖 AI working" },
  { key: "needs_you", label: "⏸ Needs you" },
  { key: "human", label: "👤 Person-owned" },
  { key: "stalled", label: "⚠ Stalled" },
  { key: "tocall", label: "☎ To call (cold, no sequence)" },
];
const TYPE_FILTERS: LeadType[] = ["google_ad", "google_search", "ai_chat", "facebook", "other_site", "website", "mailercity", "cold", "referral", "tradeshow", "linkedin", "customer", "manual"];

// Multi-select filter chip — an obvious button, not a dropdown (Benjy couldn't
// find things behind menus).
function Chip({ on, label, count, onClick, tone = "gray" }: { on: boolean; label: string; count?: number; onClick: () => void; tone?: "gray" | "brand" }) {
  return (
    <button type="button" onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors ${
        on ? (tone === "brand" ? "border-brand-500 bg-brand-500 text-white" : "border-gray-800 bg-gray-800 text-white")
           : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"}`}>
      <span>{label}</span>
      {count !== undefined && <span className={on ? "opacity-80" : "text-gray-400"}>{count}</span>}
    </button>
  );
}

// Filter dropdown (Benjy 9/22: "clear this area and make these drop downs").
// One button per filter group; the menu lists options with counts. Multi-select
// unless `single`. Empty selection = the "all" choice.
function Dropdown({ label, all, allCount, options, selected, onChange, single = false }: {
  label: string; all: string; allCount: number;
  options: { key: string; label: string; count: number }[];
  selected: Set<string>; onChange: (s: Set<string>) => void; single?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  const picked = options.filter((o) => selected.has(o.key));
  const summary = picked.length === 0 ? all : picked.length <= 2 ? picked.map((o) => o.label).join(", ") : `${picked[0].label} +${picked.length - 1}`;
  const isSet = picked.length > 0;
  const pick = (k: string) => {
    if (single) { onChange(selected.has(k) ? new Set() : new Set([k])); setOpen(false); return; }
    const n = new Set(selected); if (n.has(k)) n.delete(k); else n.add(k); onChange(n);
  };
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-8 max-w-[240px] items-center gap-1.5 rounded-md border px-2.5 text-xs ${isSet ? "border-brand-500 bg-brand-50 text-brand-700 font-medium" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"}`}>
        <span className={isSet ? "text-brand-500" : "text-gray-400"}>{label}</span>
        <span className="truncate">{summary}</span>
        <svg className="h-3.5 w-3.5 shrink-0 opacity-60" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 8l4 4 4-4" /></svg>
      </button>
      {open && (
        <div className="absolute left-0 top-9 z-30 min-w-[220px] max-h-80 overflow-auto rounded-md border border-gray-200 bg-white p-1 shadow-lg">
          <button type="button" onClick={() => { onChange(new Set()); if (single) setOpen(false); }}
            className={`flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs hover:bg-gray-50 ${!isSet ? "bg-gray-100 font-medium" : ""}`}>
            <span>{all}</span><span className="text-gray-400">{allCount}</span>
          </button>
          {options.map((o) => {
            const on = selected.has(o.key);
            return (
              <button key={o.key} type="button" onClick={() => pick(o.key)}
                className={`flex w-full items-center justify-between gap-4 rounded px-2.5 py-1.5 text-left text-xs hover:bg-gray-50 ${on ? "bg-brand-50 text-brand-700 font-medium" : "text-gray-700"}`}>
                <span className="flex items-center gap-1.5">{!single && <span className={`inline-block h-3 w-3 rounded-sm border ${on ? "border-brand-600 bg-brand-600" : "border-gray-300"}`} />}{o.label}</span>
                <span className="text-gray-400">{o.count}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Next task (Shimmie 9/23): one line from the rep's own notes. Kind badge +
// task text; hover shows the note it came from; ↻ recomputes.
const TASK_KIND: Record<string, { label: string; cls: string }> = {
  call: { label: "Call", cls: "bg-blue-50 text-blue-700 border-blue-200" },
  text: { label: "Text", cls: "bg-blue-50 text-blue-700 border-blue-200" },
  email: { label: "Email", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  quote: { label: "Quote", cls: "bg-green-50 text-green-700 border-green-200" },
  internal: { label: "Internal", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  wait: { label: "Wait", cls: "bg-gray-100 text-gray-600 border-gray-200" },
};
function NextTaskCell({ l, onUpdate }: { l: Lead; onUpdate: (p: Partial<Lead>) => void }) {
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    setBusy(true);
    try {
      const r = await fetch("/api/leads/next-task", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: l.id }) });
      const d = await r.json();
      if (r.ok) onUpdate({ nextTask: d.nextTask, nextTaskKind: d.nextTaskKind, nextTaskBasis: d.nextTaskBasis, nextTaskAt: d.nextTaskAt });
    } finally { setBusy(false); }
  };
  const k = l.nextTaskKind && TASK_KIND[l.nextTaskKind];
  const hasNotes = !!l.lastNote;
  return (
    <div className="flex items-start gap-1.5">
      <div className="min-w-0 flex-1">
        {l.nextTask && k ? (
          <div title={l.nextTaskBasis ? `From the notes: "${l.nextTaskBasis}"` : undefined}>
            <span className={`mr-1 inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${k.cls}`}>{k.label}</span>
            <span className="text-xs text-gray-800">{l.nextTask}</span>
            {l.nextTaskBasis && <span className="block truncate text-[10px] text-gray-400">“{l.nextTaskBasis}”</span>}
          </div>
        ) : (
          <span className="text-[11px] text-gray-400">{l.nextTaskKind === "none" && l.nextTaskBasis ? "Notes don't say — add a note with the next step" : "No rep notes yet — add one and the next step appears here"}</span>
        )}
      </div>
      <button type="button" onClick={refresh} disabled={busy || !hasNotes} title="Recompute from the notes" className="shrink-0 text-gray-400 hover:text-gray-700 disabled:opacity-40">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "↻"}</button>
    </div>
  );
}

// Account overview (Shimmie 9/24): "a brief overview ... a glimpse into the
// full history of the account, based off the notes." Stored on the lead so
// it opens instantly; the button (re)writes it.
function AccountSummary({ l, onUpdate }: { l: Lead; onUpdate: (p: Partial<Lead>) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/leads/summary", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: l.id }) });
      const d = await r.json();
      if (!r.ok) setErr(d.error || "Could not write the overview"); else onUpdate({ summary: d.summary, summaryAt: d.summaryAt, summaryNotes: d.summaryNotes });
    } catch { setErr("Could not reach the server"); }
    finally { setBusy(false); }
  };
  return (
    <div className="sm:col-span-3 rounded-md border border-gray-200 bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-gray-500">Account overview{l.summaryAt && <span className="ml-2 font-normal text-gray-400">as of {fmtShort(l.summaryAt)}{l.summaryNotes ? ` · ${l.summaryNotes} notes` : ""}</span>}</span>
        <button type="button" onClick={run} disabled={busy} className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}{busy ? "Reading the notes…" : l.summary ? "Refresh overview" : "Summarize account"}
        </button>
      </div>
      {err && <div className="mt-1 text-xs text-red-600">{err}</div>}
      {l.summary ? (
        <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-gray-800">{l.summary}</p>
      ) : (
        <p className="mt-1 text-xs text-gray-400">One click writes a short history of this account from its notes: who they are, how we connected, what happened, where it stands.</p>
      )}
    </div>
  );
}

// Does this lead have anything to dial or write to? Confirmed primaries or
// the candidate dumps on any contact, plus the legacy fields.
function contactInfo(l: Lead): { phone: boolean; email: boolean } {
  const cs = l.contacts || [];
  const phone = cs.some((c) => !!(c.phone || c.phoneCandidates)) || !!l.contactPhone || !!(l.numbers && /\d{7}/.test(l.numbers));
  const email = cs.some((c) => !!(c.email || c.emailCandidates)) || !!l.contactEmail || !!l.contactEmail2;
  return { phone, email };
}

// Follow-up state: "due" = date is today or past, "upcoming" = future.
function dueState(l: Lead): "due" | "upcoming" | null {
  if (l.followUpDoneAt) return null; // completed follow-ups drop off the due list
  if (!l.followUpAt) return null;
  // Compare calendar days, not instants (Shimmie 9/23: "due" showed a day early).
  // followUpAt is anchored at noon UTC, so its UTC date is the date that was picked.
  const picked = new Date(l.followUpAt).toISOString().slice(0, 10);
  const n = new Date(); const today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
  return picked <= today ? "due" : "upcoming";
}
const fmtShort = (s: string) => new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric" });
// Follow-up dates are calendar days anchored at noon UTC -> show the UTC date, never shifted by local time.
const fmtDay = (s: string) => new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

// Owner filter key: first name, lowercased. ownerName is free text ("Benjy",
// "Shimmie Jacoby", "", "TBD"), so everything unassigned collapses to one bucket.
const ownerKey = (l: Lead) => {
  const first = (l.ownerName || "").trim().split(/\s+/)[0].toLowerCase();
  return !first || first === "tbd" ? "tbd" : first;
};
const ownerLabel = (k: string) => k === "tbd" ? "Unassigned" : k === "house" ? "House account" : k.charAt(0).toUpperCase() + k.slice(1);

// Flexible line SKUs added 10/18 (Benjy: pouches / sachets / stick packs; several = Flexible Packaging)
// A-Z by company, ignoring case and a leading "The" (Benjy + Simon 10/21).
const sortName = (n: string) => n.trim().replace(/^the\s+/i, "");
const byCompany = (a: { companyName: string }, b: { companyName: string }) =>
  sortName(a.companyName).localeCompare(sortName(b.companyName), "en", { sensitivity: "base", numeric: true });
// "New" ribbon for 7 days after a lead is added, so callers know it still needs a number.
const NEW_DAYS = 7;
const isNewLead = (l: { createdAt?: string }) => !!l.createdAt && Date.now() - new Date(l.createdAt).getTime() < NEW_DAYS * 86400e3;
// Once the quote is out the clock goes away (Simon 12/15/26): status set to Quote Sent by hand, or Jessica sent it.
const quoteIsOut = (l: { stage?: string | null; agentStatus?: string | null }) => /^(quote )?sent\b/i.test((l.stage || "").trim()) || ["sent", "followup_1", "followup_2", "followup_3", "quote_no_reply"].includes(l.agentStatus || "");
// How long an open inbound lead has been waiting (Simon 12/14/26): calendar time since it came in.
// Gray under a day, amber 1-3 days, red 3 days and up.
function waitBadge(createdAt: string | undefined, now: number): { text: string; cls: string; title: string } | null {
  if (!createdAt) return null;
  const mins = Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / 60000));
  const d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), m = mins % 60;
  const text = d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
  const cls = d >= 3 ? "bg-red-100 text-red-800" : d >= 1 ? "bg-amber-100 text-amber-800" : "bg-gray-100 text-gray-600";
  return { text, cls, title: `Came in ${new Date(createdAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` };
}

const PRODUCTS = ["Folding Carton", "Commercial Print", "Flexible Packaging", "Pouches", "Sachets", "Stick Packs", "Labels", "Packaging", "Mailers", "MailerCity"];
// "House" = house account (Benjy 9/22): no mailbox of its own, Benjy and Nitay
// share it and both get its follow-up reminders.
const OWNERS = ["Benjy", "Albert", "Nitay", "Lee", "Shimmie", "Kelsey", "Suzanne", "Barry", "Bruce", "Grace", "Denise", "Jessica", "House", "TBD"]; // Denise = ASI accounts (Benjy 11/24/26)
// Industry filter (Benjy 9/17): search by Skincare / Nutra / Co-Manufacturer...
// Matches the free-text End market so older rows classify too; a lead can be
// in more than one (a nutra CDMO is Nutra AND Co-Manufacturer).
const INDUSTRIES: [string, RegExp][] = [
  ["Skincare / Cosmetics", /skin|cosmet|beauty|derma|hair|personal care|nail/i],
  ["Nutra", /nutra|supplement|vitamin|probiotic|gummy|gummies/i],
  ["Co-Manufacturer", /co-?man|cdmo|contract manuf|private label|co-?pack|store-brand|white label/i],
  ["Healthcare / OTC", /health|otc|pharma|medical|drug|dental|diagnostic/i],
  ["Food & Beverage", /food|bev|snack|coffee|tea|candy|confection|pet/i],
  ["Consumer Products", /consumer|household|home|toy|electronics|apparel/i],
];
const INDUSTRY_OPTIONS = ["Skincare / Cosmetics", "Nutraceutical", "Healthcare / OTC", "Food & Beverage", "Consumer Products", "Industrial / Other"];
// Shimmie 9/23: four states a rep actually moves a lead through. Older values
// (Break in, TBD, Touch base...) were migrated; the agent writes its own plain-
// English stage on inbound leads, which the row keeps showing as-is.
const STAGE_LEAD = ["New Lead (Not contacted)", "Actively Working (Call, Text and Email)", "Quote Needed (Specs Received)", "Quote Sent"];
// Shimmie 9/24 (asked twice): one list everywhere, Qualified included.
const STAGE_QUAL = STAGE_LEAD;
// Existing customers (Benjy 12/2/26): Active = ordered in 2026, Inactive = no orders this year.
const STAGE_CUST = ["Active", "Inactive"];
const stagesFor = (ps: string) => (ps === "CUSTOMER" ? STAGE_CUST : ps === "QUALIFIED" ? STAGE_QUAL : STAGE_LEAD);
// Inbound and Prospecting are both the LEAD stage, split by how the record
// ARRIVED (Benjy 8/7: "leave cold/organic entirely separate"). They're
// top-level rather than a filter inside Leads because a filter is still one
// shared pile you have to remember to narrow — which was the whole complaint.
// Once a lead is qualified it leaves both and origin becomes a badge.
const STAGES = [
  { key: "INBOUND", label: "Inbound", stage: "LEAD", origin: "inbound" as LeadOrigin },
  { key: "PROSPECTING", label: "Prospecting", stage: "LEAD", origin: "prospecting" as LeadOrigin },
  { key: "QUALIFIED", label: "Qualified prospects", stage: "QUALIFIED" },
  { key: "CUSTOMER", label: "Existing customers", stage: "CUSTOMER" }, // every active customer (Benjy 12/2/26); Active = ordered in 2026
  { key: "LOST", label: "Lost", stage: "LOST" },
] as const;
const tabOf = (k: string) => STAGES.find((t) => t.key === k) || STAGES[1];
// Both lead tabs render the same table. The only difference between them is
// which records they hold — same columns, same controls, same actions.
const isLeadTab = (k: string) => k === "INBOUND" || k === "PROSPECTING";
// Module scope on purpose: the counts/waiting memos above the render use this,
// and a const arrow declared lower in the component is not yet initialized when
// they run.
const inTab = (l: Lead, key: string) => {
  const t = tabOf(key);
  return l.pipelineStage === t.stage && (!("origin" in t) || l.origin === (t as any).origin);
};

const selCls = "h-8 w-full rounded-md border border-gray-300 bg-white px-1.5 text-xs text-gray-800 focus:border-brand-500 focus:outline-none";
const priColor = (p: number | null) => p === 1 ? "text-red-600" : p === 2 ? "text-amber-600" : "text-gray-400";

// Latest prototype per lead, for the status line on each lead (Benjy 11/18).
function useLeadPrototypes() {
  const [byLead, setByLead] = useState<Record<string, ProtoLite>>({});
  useEffect(() => {
    fetch("/api/prototypes").then((r) => r.json()).then((d) => {
      const m: Record<string, ProtoLite> = {};
      for (const p of (d.prototypes || []) as ProtoLite[]) if (p.leadId && p.status !== "dropped") m[p.leadId] = p;
      setByLead(m);
    }).catch(() => {});
  }, []);
  return byLead;
}

export default function PipelinePage() {
  const protoByLead = useLeadPrototypes();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [active, setActive] = useState<string>("PROSPECTING");
  const [search, setSearch] = useState("");
  const [industry, setIndustry] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [dueOnly, setDueOnly] = useState(false);
  const [incOnly, setIncOnly] = useState(false); // "Inc 5000" tag toggle (Benjy 11/12)
  // Filter bar (Benjy 8/2). Empty set = "All" for that group; groups AND together.
  const [modeF, setModeF] = useState<Set<string>>(new Set());
  const [typeF, setTypeF] = useState<Set<string>>(new Set());
  const [regionF, setRegionF] = useState<Set<string>>(new Set());
  const [stateF, setStateF] = useState("");
  // Per-person filter (Benjy 8/5) — a rep should be able to see only his own
  // book. Keyed by lowercased first name, which is how ownerName is stored.
  const [ownerF, setOwnerF] = useState<Set<string>>(new Set());
  const [me, setMe] = useState<string>("");
  // Manual sub-status filter + Summary/Full view (Benjy 9/22: columns "very
  // congested"; core = Company, Owner, Sub-status, Follow-up, Actions).
  const [subF, setSubF] = useState<Set<string>>(new Set());
  // Contact info filter (Shimmie 9/24): which leads actually have a phone or
  // email to work with. Counts confirmed primaries AND the candidate dumps.
  const [contactF, setContactF] = useState<Set<string>>(new Set());
  const [tierF, setTierF] = useState<Set<string>>(new Set());
  // Verification filter + bulk run (Simon 12/7/26): free checks, a few at a time from the browser.
  const [verifyF, setVerifyF] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);
  const [view, setViewState] = useState<"summary" | "full">("summary");
  useEffect(() => { try { const v = localStorage.getItem("pipeline.view"); if (v === "full" || v === "summary") setViewState(v); } catch { /* private mode */ } }, []);
  const setView = (v: "summary" | "full") => { setViewState(v); try { localStorage.setItem("pipeline.view", v); } catch { /* ignore */ } };
  const full = view === "full";
  // Per-field validation messages, keyed "<leadId>:<field>".
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const toggle = (set: Set<string>, upd: (s: Set<string>) => void) => (k: string) => {
    const n = new Set(set);
    if (n.has(k)) n.delete(k); else n.add(k);
    upd(n);
  };

  const load = () => {
    fetch("/api/leads")
      .then((r) => { if (r.status === 403 || r.status === 401) { setForbidden(true); return { leads: [] }; } return r.json(); })
      .then((d) => setLeads(d.leads || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  };
  useEffect(load, []);
  useEffect(() => {
    fetch("/api/auth/session")
      .then((r) => r.json())
      .then((d) => setMe(((d?.user?.name || "").trim().split(/\s+/)[0] || "").toLowerCase()))
      .catch(() => {});
  }, []);

  const counts = useMemo(() => {
    const c: Record<string, number> = { INBOUND: 0, PROSPECTING: 0, QUALIFIED: 0, CUSTOMER: 0, LOST: 0 };
    leads.forEach((l) => { STAGES.forEach((t) => { if (inTab(l, t.key)) c[t.key]++; }); });
    return c;
  }, [leads]);
  // Anything in the Inbound queue that a person hasn't answered yet. Drives the
  // amber treatment on the tab so a waiting inquiry is visible from any screen.
  const inboundWaiting = useMemo(
    () => leads.filter((l) => inTab(l, "INBOUND") && (l.mode === "needs_you" || l.mode === "idle")).length,
    [leads],
  );

  // Counts every stage the morning reminder email covers, so the badge and the
  // email can never disagree about what's due (Benjy 8/6).
  const REMINDER_STAGES = ["LEAD", "QUALIFIED", "CUSTOMER"];
  const dueCount = useMemo(() => leads.filter((l) => REMINDER_STAGES.includes(l.pipelineStage) && dueState(l) === "due").length, [leads]);

  // Outbound-agent campaign counters (LEAD stage only).
  const outreach = useMemo(() => {
    const L = leads.filter((l) => inTab(l, active));
    const inSeq = ["intro_sent", "followup_1", "followup_2"];
    return {
      emailed: L.filter((l) => !!l.outreachStatus).length,
      inSeq: L.filter((l) => inSeq.includes(l.outreachStatus || "")).length,
      replied: L.filter((l) => l.outreachStatus === "replied").length,
      done: L.filter((l) => l.outreachStatus === "done").length,
      bounced: L.filter((l) => l.outreachStatus === "bounced").length,
      notContacted: L.filter((l) => !l.outreachStatus && !l.agentHold).length,
    };
  }, [leads, active]);

  const q = search.trim().toLowerCase();
  const IN_SEQUENCE = ["intro_sent", "followup_1", "followup_2"];
  // "To call" = we sourced them (cold/manual) AND no email sequence is running
  // AND the agent isn't mid-conversation. Cold leads DO get Jessica's emails —
  // this is the subset where the phone is the next move (Benjy 8/2).
  const isToCall = (l: Lead) =>
    (l.leadType === "cold" || l.leadType === "manual") &&
    !IN_SEQUENCE.includes(l.outreachStatus || "") &&
    l.mode !== "ai" && l.mode !== "needs_you";
  const matchesMode = (l: Lead) => modeF.size === 0 || [...modeF].some((k) =>
    k === "stalled" ? l.stalled : k === "tocall" ? isToCall(l) : l.mode === k);
  const inStage = useMemo(() => leads.filter((l) => inTab(l, active)), [leads, active]);
  // 1,700 customer cards (12/2/26): draw 300 rows at a time so the page stays quick.
  // Existing customers: one click for Active (ordered this year) vs Inactive (Benjy 12/2/26).
  const [activity, setActivity] = useState<"" | "active" | "inactive">("");
  const [shown, setShown] = useState(300);
  useEffect(() => { setShown(300); }, [active]);
  // Downstream tabs keep an origin toggle so the two sides stay measurable all
  // the way to Customer / Lost — the blended hit rate describes neither.
  const [originF, setOriginF] = useState<LeadOrigin | "">("");
  const showOriginToggle = ["QUALIFIED", "CUSTOMER", "LOST"].includes(active);
  const originCounts = useMemo(() => {
    const c = { inbound: 0, prospecting: 0 };
    inStage.forEach((l) => { c[l.origin] = (c[l.origin] || 0) + 1; });
    return c;
  }, [inStage]);
  const visible = inStage
    .filter((l) => !dueOnly || dueState(l) === "due")
    .filter((l) => !incOnly || /inc\s*5/i.test(l.tags || ""))
    .filter(matchesMode)
    .filter((l) => typeF.size === 0 || typeF.has(l.leadType))
    .filter((l) => regionF.size === 0 || regionF.has(l.region))
    .filter((l) => !stateF || (l.state || "").trim().toUpperCase() === stateF)
    .filter((l) => ownerF.size === 0 || ownerF.has(ownerKey(l)))
    .filter((l) => active !== "CUSTOMER" || !activity || (activity === "inactive" ? l.stage === "Inactive" : l.stage !== "Inactive"))
    .filter((l) => subF.size === 0 || subF.has(l.stage || "—"))
    .filter((l) => tierF.size === 0 || tierF.has(l.tier ? String(l.tier) : "none"))
    .filter((l) => verifyF.size === 0 || verifyF.has(l.verifyVerdict || "unchecked"))
    .filter((l) => { const k = [...contactF][0]; if (!k) return true; const i = contactInfo(l); return k === "phone" ? i.phone : k === "email" ? i.email : k === "any" ? (i.phone || i.email) : k === "both" ? (i.phone && i.email) : !(i.phone || i.email); })
    .filter((l) => !showOriginToggle || !originF || l.origin === originF)
    .filter((l) => !q || `${l.companyName} ${l.contactName || ""} ${l.contactEmail || ""} ${l.endMarket || ""} ${l.ownerName || ""} ${l.city || ""} ${l.state || ""} ${l.lastNote?.body || ""}`.toLowerCase().includes(q))
    .filter((l) => { if (!industry) return true; const rx = INDUSTRIES.find((x) => x[0] === industry)?.[1]; return rx ? rx.test(`${l.endMarket || ""} ${l.productCategory || ""}`) : true; })
    // Always alphabetical on every tab, whatever filters are on (Benjy + Simon 10/21).
    .sort(byCompany);

  // Counts shown on the chips — scoped to the active pipeline stage so the
  // numbers match what you're looking at.
  const f = useMemo(() => {
    const mode: Record<string, number> = { ai: 0, needs_you: 0, human: 0, idle: 0, stalled: 0, tocall: 0 };
    const type: Record<string, number> = {};
    const region: Record<string, number> = {};
    const owner: Record<string, number> = {};
    const sub: Record<string, number> = {};
    const contact = { phone: 0, email: 0, any: 0, both: 0, none: 0 };
    const tier: Record<string, number> = { "1": 0, "2": 0, "3": 0, none: 0 };
    const sector: Record<string, number> = {};
    const verify: Record<string, number> = {};
    const states = new Set<string>();
    inStage.forEach((l) => {
      owner[ownerKey(l)] = (owner[ownerKey(l)] || 0) + 1;
      sub[l.stage || "—"] = (sub[l.stage || "—"] || 0) + 1;
      tier[l.tier ? String(l.tier) : "none"]++;
      verify[l.verifyVerdict || "unchecked"] = (verify[l.verifyVerdict || "unchecked"] || 0) + 1;
      { const i = contactInfo(l); if (i.phone) contact.phone++; if (i.email) contact.email++; if (i.phone || i.email) contact.any++; else contact.none++; if (i.phone && i.email) contact.both++; }
      for (const [n, rx] of INDUSTRIES) if (rx.test(`${l.endMarket || ""} ${l.productCategory || ""}`)) sector[n] = (sector[n] || 0) + 1;
      mode[l.mode] = (mode[l.mode] || 0) + 1;
      if (l.stalled) mode.stalled++;
      if (isToCall(l)) mode.tocall++;
      type[l.leadType] = (type[l.leadType] || 0) + 1;
      region[l.region] = (region[l.region] || 0) + 1;
      const s = (l.state || "").trim().toUpperCase();
      if (s) states.add(s);
    });
    return { mode, type, region, owner, sub, sector, contact, tier, verify, states: [...states].sort() };
  }, [inStage]);
  const anyFilter = incOnly || modeF.size > 0 || typeF.size > 0 || regionF.size > 0 || ownerF.size > 0 || !!stateF || subF.size > 0 || contactF.size > 0 || tierF.size > 0 || verifyF.size > 0 || !!industry || (showOriginToggle && !!originF);
  // Three at a time from the browser so nothing runs past a server time limit; the list updates as each lands.
  const runBulkVerify = async (ids: string[]) => {
    if (!ids.length || bulk) return;
    let done = 0; setBulk({ done, total: ids.length });
    const queue = [...ids];
    const worker = async () => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        try {
          const r = await fetch("/api/leads/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
          if (r.ok) { const x = await r.json(); setLeads((p) => p.map((l) => l.id === id ? { ...l, verifyVerdict: x.verdict } : l)); }
        } catch { /* skip; it stays unchecked */ }
        done++; setBulk({ done, total: ids.length });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setBulk(null);
  };

  // Optimistic inline patch.
  // Saves must CONFIRM they landed (Benjy 7/20: he and Nitay both lost edits
  // during deploy churn because failures were silently swallowed). On failure:
  // one retry, then alert + reload so the screen never lies about saved state.
  const savePut = async (payload: Record<string, unknown>) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch("/api/leads", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
        if (res.ok) return true;
        // A 400 is a VALIDATION rejection, not a server failure — the value the
        // user typed is bad (e.g. a half-finished URL saved mid-type). Show the
        // problem inline on that field and STOP: do NOT retry, do NOT reload,
        // do NOT wipe their edit with a scary popup (Benjy 8/12 — this was
        // eating edits all day). The bad value stays in the box to be fixed.
        if (res.status === 400) {
          const d = await res.json().catch(() => ({}));
          const id = payload.id as string | undefined;
          if (id && d.field) setFieldErr((p) => ({ ...p, [`${id}:${d.field}`]: (d.error || "Invalid value").replace(/^[^:]+:\s*/, "") }));
          return false;
        }
      } catch { /* network error — retry */ }
      await new Promise((r) => setTimeout(r, 800));
    }
    alert("That change did NOT save (server hiccup). The page will refresh - please re-enter it.");
    load();
    return false;
  };
  // The Source dropdown is bound to the SERVER-COMPUTED leadType, so setting
  // only the override left the cell showing the old value — it looked like the
  // click did nothing. Move both in one go (Benjy 8/2).
  const setLeadType = async (id: string, value: LeadType) => {
    setLeads((p) => p.map((l) => (l.id === id ? { ...l, leadType: value, leadTypeOverride: value } : l)));
    await savePut({ id, leadTypeOverride: value });
  };
  // Mark as spam / Not spam (Benjy 12/7/26). Spam moves every lead from the same
  // email to Lost, so reload the list afterward to show all of them.
  const setSpam = async (l: Lead, spam: boolean) => {
    const who = l.contactEmail ? ` from ${l.contactEmail}` : "";
    const msg = spam
      ? `Mark ${l.companyName} as spam?\n\nThis moves it${l.contactEmail ? " and every other lead" + who : ""} to Lost, and Jessica will not contact or answer them. Future website forms${who} are filed as spam automatically.`
      : `Reopen ${l.companyName} as a real lead?\n\nIt moves back to Leads. Jessica stays off it, so a person needs to follow up.`;
    if (!confirm(msg)) return;
    const ok = await savePut({ id: l.id, markSpam: spam });
    if (ok) load();
  };
  // "Price it on FlexPack and email me" (Benjy 12/13/26): prices a pouch/label/bag lead and
  // emails it to whoever clicked. Nothing goes to the customer.
  const [pricing, setPricing] = useState<string | null>(null);
  const [requote, setRequote] = useState<Lead | null>(null); // paste the customer's email, reprice (Benjy 12/23/26)
  // Ticks once a minute so the inbound wait clocks run (Simon 12/14/26).
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNowTick(Date.now()), 60000); return () => clearInterval(t); }, []);
  const flexPrice = async (l: Lead) => {
    if (!confirm(`Price ${l.companyName} on FlexPack and email it to you?\n\nNothing goes to the customer.${l.agentStatus === "sales_hold" ? " It's in sales review, so this also makes the lead yours." : ""}`)) return;
    setPricing(l.id);
    try {
      const r = await fetch("/api/leads/flex-price", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: l.id }) });
      const j = await r.json().catch(() => ({}));
      alert(j.message || j.error || "Something went wrong. Try again.");
      if (r.ok) load();
    } finally { setPricing(null); }
  };
  const patch = async (id: string, field: string, value: any) => {
    setLeads((p) => p.map((l) => l.id === id ? { ...l, [field]: value } : l));
    await savePut({ id, [field]: value });
  };
  // Local-only edit (no save) — for controlled inputs that save on blur.
  const setLocal = (id: string, field: string, value: any) => setLeads((p) => p.map((l) => l.id === id ? { ...l, [field]: value } : l));

  // AUTOSAVE (Benjy 8/5 — Albert: "I put info in and it doesn't save").
  // Every text field used to commit on blur ONLY. If the input went away before
  // it lost focus — collapsing the row, hitting refresh, closing the tab,
  // clicking a sidebar link — no blur ever fired and the typing was gone with
  // no error, which is exactly what "it didn't save" looks like. Now typing
  // schedules a save ~1s after you stop, blur still flushes immediately, and
  // anything still pending is flushed on the way out.
  const pending = useRef<Record<string, { id: string; field: string; value: any; timer: any }>>({});
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const commit = async (id: string, field: string, value: any) => {
    setSaveState("saving");
    const ok = await savePut({ id, [field]: value });
    setSaveState(ok ? "saved" : "idle");
  };
  const edit = (id: string, field: string, value: any) => {
    setLocal(id, field, value);
    const k = `${id}:${field}`;
    if (pending.current[k]) clearTimeout(pending.current[k].timer);
    pending.current[k] = { id, field, value, timer: setTimeout(() => { delete pending.current[k]; commit(id, field, value); }, 1000) };
  };
  // Drop a queued autosave — used when a value fails validation, so the
  // debounce timer can't write the bad value a second after we rejected it.
  const cancelPending = (id: string, field: string) => {
    const k = `${id}:${field}`;
    if (pending.current[k]) { clearTimeout(pending.current[k].timer); delete pending.current[k]; }
  };
  const flush = (id: string, field: string, value: any) => {
    const k = `${id}:${field}`;
    // Blur used to save unconditionally, so merely tabbing through a field
    // fired a PUT -- and on a New Lead that tripped the sub-status gate with a
    // red error the rep never asked for (Benjy 9/28, Life Extension).
    if (!pending.current[k]) return;
    clearTimeout(pending.current[k].timer); delete pending.current[k];
    commit(id, field, value);
  };
  useEffect(() => {
    // Last line of defence: a real page exit (refresh, tab close, external
    // link) can't be awaited, so push anything still queued with sendBeacon —
    // it survives unload, unlike fetch.
    const bail = () => {
      const q = Object.values(pending.current);
      if (!q.length) return;
      for (const { id, field, value } of q) {
        try { navigator.sendBeacon("/api/leads?beacon=1", new Blob([JSON.stringify({ id, [field]: value })], { type: "application/json" })); } catch { /* best effort */ }
      }
      pending.current = {};
    };
    window.addEventListener("pagehide", bail);
    return () => { window.removeEventListener("pagehide", bail); bail(); };
  }, []);
  useEffect(() => {
    if (saveState !== "saved") return;
    const t = setTimeout(() => setSaveState("idle"), 1500);
    return () => clearTimeout(t);
  }, [saveState]);
  const move = async (id: string, pipelineStage: string) => {
    setLeads((p) => p.map((l) => l.id === id ? { ...l, pipelineStage } : l));
    await savePut({ id, pipelineStage });
  };
  // "I've got this" — stand the agent down so the lead drops off the daily
  // digest. The lead itself stays open; only the reminder stops.
  const markHandled = async (l: Lead) => {
    if (!confirm(`Stop the daily reminder for ${l.companyName}?

The lead stays open in the pipeline — you're just telling Godzilla a human has it.`)) return;
    setLeads((p) => p.map((x) => x.id === l.id ? { ...x, agentStatus: "closed", mode: "human" as LeadMode } : x));
    await savePut({ id: l.id, agentStatus: "closed" });
  };
  // Which tab a record currently sits in — so "Move to…" never offers you the
  // tab you're already on.
  const tabKeyOf = (l: Lead) => l.pipelineStage === "LEAD" ? (l.origin === "inbound" ? "INBOUND" : "PROSPECTING") : l.pipelineStage;
  // Moving across the Inbound/Prospecting wall is a deliberate human act, so it
  // sets originOverride; moving between stages sets pipelineStage. Some moves
  // do both (Lost -> Inbound reopens the record AND puts it on the inbound side).
  const moveToTab = async (l: Lead, key: string) => {
    const t = tabOf(key);
    const payload: Record<string, unknown> = { id: l.id };
    if (l.pipelineStage !== t.stage) payload.pipelineStage = t.stage;
    const wantOrigin = (t as any).origin as LeadOrigin | undefined;
    if (wantOrigin && l.origin !== wantOrigin) payload.originOverride = wantOrigin;
    if (Object.keys(payload).length === 1) return;
    setLeads((p) => p.map((x) => x.id === l.id
      ? { ...x, pipelineStage: t.stage, ...(wantOrigin ? { origin: wantOrigin } : {}) }
      : x));
    await savePut(payload);
  };
  const convert = async (id: string) => {
    await savePut({ id, convert: true });
    load();
  };

  if (loading) return <div className="flex items-center justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-gray-400" /></div>;
  if (forbidden) return (
    <div className="max-w-md mx-auto mt-20 text-center">
      <Lock className="h-10 w-10 mx-auto text-gray-300 mb-3" />
      <h1 className="text-lg font-semibold text-gray-900">Restricted</h1>
      <p className="text-sm text-gray-500 mt-1">The sales pipeline is limited to authorized users.</p>
    </div>
  );

  return (
    <div className="space-y-5">
      {requote && <RequoteModal lead={requote} onClose={() => setRequote(null)} onDone={() => { setRequote(null); load(); }} />}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <TrendingUp className="h-6 w-6 text-brand-600" />
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Sales Pipeline</h1>
            <p className="text-sm text-gray-500">{leads.length} records across 4 stages</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
            {(() => { const todo = visible.filter((l) => !l.verifyVerdict); return (todo.length > 0 || bulk) && (
              <button type="button" disabled={!!bulk} onClick={() => runBulkVerify(todo.map((l) => l.id))} className="inline-flex items-center gap-1.5 rounded-lg text-xs px-2.5 py-1.5 font-semibold bg-emerald-50 text-emerald-800 hover:bg-emerald-100 disabled:opacity-70" title="Free check of every lead on screen that has not been verified yet (website, email domain, FDA recalls). No AI, no cost.">
                {bulk ? `Verifying ${bulk.done} of ${bulk.total}…` : `Verify ${todo.length} unchecked`}
              </button>
            ); })()}
            <button onClick={() => setIncOnly((v) => !v)} className={`inline-flex items-center gap-1.5 rounded-lg text-xs px-2.5 py-1.5 font-semibold ${incOnly ? "bg-indigo-600 text-white" : "bg-indigo-50 text-indigo-700"}`} title="Only Inc. 5000 honorees">Inc 5000{incOnly ? "" : ` (${inStage.filter((l) => /inc\s*5/i.test(l.tags || "")).length})`}</button>
          {dueCount > 0 && (
            <button onClick={() => setDueOnly((v) => !v)} className={`inline-flex items-center gap-1.5 rounded-lg text-xs px-2.5 py-1.5 ${dueOnly ? "bg-amber-500 text-white" : "bg-amber-50 text-amber-700"}`}>
              <Bell className="h-3.5 w-3.5" /> {dueCount} follow-up{dueCount > 1 ? "s" : ""} due
            </button>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-brand-50 text-brand-700 text-xs px-2.5 py-1.5"><Lock className="h-3.5 w-3.5" /> Private · Benjy, Nitay, Albert, Lee</span>
          <Button variant="outline" onClick={() => setShowImport(true)} className="gap-2"><Upload className="h-4 w-4" />Import leads</Button>
          <Button onClick={() => setShowAdd(true)} className="gap-2"><Plus className="h-4 w-4" />Add lead</Button>
        </div>
      </div>
      <MyPrototypes />

      {/* Stage cards. Inbound goes amber whenever an inquiry is sitting
          unanswered, so it's visible from whichever tab you're on. */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {STAGES.map((s) => {
          const waiting = s.key === "INBOUND" && inboundWaiting > 0 && active !== "INBOUND";
          return (
            <button key={s.key} onClick={() => setActive(s.key)}
              title={s.key === "INBOUND" ? "Inquiries that came to us — website form, ads, MailerCity. Answer these."
                   : s.key === "PROSPECTING" ? "Names we sourced ourselves. Call these." : undefined}
              className={`text-left rounded-xl p-3 transition-colors border-2 ${
                active === s.key ? "bg-white border-brand-500"
                : waiting ? "bg-amber-50 border-amber-300 hover:bg-amber-100"
                : "bg-gray-50 border-transparent hover:bg-gray-100"}`}>
              <div className={`text-xs ${waiting ? "text-amber-700 font-medium" : "text-gray-500"}`}>
                {s.label}{waiting ? ` · ${inboundWaiting} waiting` : ""}
              </div>
              <div className={`text-2xl font-bold ${waiting ? "text-amber-800" : "text-gray-900"}`}>{counts[s.key] || 0}</div>
            </button>
          );
        })}
      </div>

      {/* Filter bar as dropdowns (Benjy 9/22) — replaced five rows of chips.
          Each group is one button; groups AND together; a set filter turns blue. */}
      <div className="flex flex-wrap items-center gap-2">
        {active === "CUSTOMER" && (() => {
          const inact = inStage.filter((l) => l.stage === "Inactive").length;
          const opts: ["" | "active" | "inactive", string, number][] = [["", "All", inStage.length], ["active", "Active", inStage.length - inact], ["inactive", "Inactive", inact]];
          return (
            <span className="inline-flex overflow-hidden rounded-md border border-gray-300 text-xs" title="Active = ordered this year. Inactive = on the customer list, no orders this year.">
              {opts.map(([k, label, n]) => <button key={label} type="button" onClick={() => setActivity(k)} className={`px-2.5 py-1.5 ${activity === k ? "bg-gray-800 text-white" : "bg-white text-gray-600 hover:bg-gray-50"}`}>{label} <span className={activity === k ? "text-gray-300" : "text-gray-400"}>{n.toLocaleString()}</span></button>)}
            </span>
          );
        })()}
        <Dropdown label="Who" all="All" allCount={inStage.length} selected={modeF} onChange={setModeF}
          options={MODE_FILTERS.map((m) => ({ key: m.key, label: m.label, count: f.mode[m.key] || 0 }))} />
        {showOriginToggle && (
          <Dropdown label="Came from" all="Both" allCount={inStage.length} single selected={originF ? new Set([originF]) : new Set()} onChange={(x) => setOriginF(([...x][0] as LeadOrigin) || "")}
            options={[{ key: "inbound", label: "↓ Inbound", count: originCounts.inbound }, { key: "prospecting", label: "↑ Prospecting", count: originCounts.prospecting }]} />
        )}
        <Dropdown label="Owner" all="Everyone" allCount={inStage.length} selected={ownerF} onChange={setOwnerF}
          options={Object.keys(f.owner).sort((a, b) => (a === me ? -1 : b === me ? 1 : 0) || (f.owner[b] - f.owner[a]) || a.localeCompare(b)).map((k) => ({ key: k, label: k === me ? `⭐ Just mine (${ownerLabel(k)})` : ownerLabel(k), count: f.owner[k] }))} />
        <Dropdown label="Tier" all="All" allCount={inStage.length} selected={tierF} onChange={setTierF}
          options={[{ key: "1", label: "Tier 1", count: f.tier["1"] }, { key: "2", label: "Tier 2", count: f.tier["2"] }, { key: "3", label: "Tier 3", count: f.tier["3"] }, { key: "none", label: "No tier", count: f.tier.none }]} />
        <Dropdown label="Verified" all="All" allCount={inStage.length} selected={verifyF} onChange={setVerifyF}
          options={[...Object.entries(VERDICTS).map(([k, v]) => ({ key: k, label: v.label, count: f.verify[k] || 0 })), { key: "unchecked", label: "Not checked yet", count: f.verify.unchecked || 0 }]} />
        <Dropdown label="Contact info" all="Any" allCount={inStage.length} single selected={contactF} onChange={setContactF}
          options={[{ key: "phone", label: "Has a phone", count: f.contact.phone }, { key: "email", label: "Has an email", count: f.contact.email }, { key: "both", label: "Has phone and email", count: f.contact.both }, { key: "any", label: "Has phone or email", count: f.contact.any }, { key: "none", label: "No contact info", count: f.contact.none }]} />
        <Dropdown label="Sub-status" all="All" allCount={inStage.length} selected={subF} onChange={setSubF}
          options={Object.keys(f.sub).sort((a, b) => (f.sub[b] - f.sub[a]) || a.localeCompare(b)).map((k) => ({ key: k, label: k === "—" ? "Not set" : k, count: f.sub[k] }))} />
        <Dropdown label="Sector" all="All" allCount={inStage.length} single selected={industry ? new Set([industry]) : new Set()} onChange={(x) => setIndustry([...x][0] || "")}
          options={INDUSTRIES.map(([n]) => ({ key: n, label: n, count: f.sector[n] || 0 }))} />
        <Dropdown label="Source" all="All" allCount={inStage.length} selected={typeF} onChange={setTypeF}
          options={TYPE_FILTERS.map((t) => ({ key: t, label: TYPE_LABELS[t], count: f.type[t] || 0 }))} />
        <Dropdown label="Where" all="All" allCount={inStage.length} selected={regionF} onChange={setRegionF}
          options={REGIONS.map((r) => ({ key: r, label: r, count: f.region[r] || 0 }))} />
        {f.states.length > 0 && (
          <Dropdown label="State" all="All" allCount={inStage.length} single selected={stateF ? new Set([stateF]) : new Set()} onChange={(x) => setStateF([...x][0] || "")}
            options={f.states.map((st) => ({ key: st, label: st, count: inStage.filter((l) => (l.state || "").trim().toUpperCase() === st).length }))} />
        )}
        {/* Benjy 12/2/26: search sits after the last filter (State), where it is easier to spot */}
        <Input placeholder="Search company, market, owner, city, notes…" aria-label="Search the pipeline" value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 w-72 border-gray-400 text-xs" />
        {anyFilter && (
          <button type="button" onClick={() => { setModeF(new Set()); setTypeF(new Set()); setRegionF(new Set()); setOwnerF(new Set()); setStateF(""); setSubF(new Set()); setContactF(new Set()); setTierF(new Set()); setVerifyF(new Set()); setIndustry(""); setOriginF(""); }}
            className="text-xs text-gray-500 hover:text-gray-800 hover:underline">Clear all</button>
        )}
        <span className="ml-auto inline-flex overflow-hidden rounded-md border border-gray-300 text-xs" title="Summary shows Company, Owner, Sub-status, Follow-up, Actions. Full shows every column.">
          <button type="button" onClick={() => setView("summary")} className={`px-2.5 py-1.5 ${!full ? "bg-gray-800 text-white" : "bg-white text-gray-600 hover:bg-gray-50"}`}>Summary</button>
          <button type="button" onClick={() => setView("full")} className={`px-2.5 py-1.5 ${full ? "bg-gray-800 text-white" : "bg-white text-gray-600 hover:bg-gray-50"}`}>Full</button>
        </span>
        {/* Visible proof an edit landed — no more guessing (Benjy 8/5). */}
        {saveState === "saving" && <span className="text-xs text-gray-500">Saving…</span>}
        {saveState === "saved" && <span className="text-xs text-green-600">✓ Saved</span>}
      </div>

      {isLeadTab(active) && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-gray-400">Outbound agent:</span>
          <span className="rounded-full border border-gray-200 bg-gray-50 px-2.5 py-1 text-gray-700"><b className="text-gray-900">{outreach.emailed}</b> emailed</span>
          <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-blue-700"><b>{outreach.inSeq}</b> in sequence</span>
          <span className="rounded-full border border-green-200 bg-green-50 px-2.5 py-1 text-green-700"><b>{outreach.replied}</b> replied</span>
          {outreach.bounced > 0 && <span className="rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-red-700"><b>{outreach.bounced}</b> bounced</span>}
          <span className="rounded-full border border-gray-200 bg-gray-100 px-2.5 py-1 text-gray-500"><b>{outreach.done}</b> done</span>
          <span className="rounded-full border border-gray-200 bg-white px-2.5 py-1 text-gray-500"><b>{outreach.notContacted}</b> not yet contacted</span>
        </div>
      )}

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className={`w-full table-fixed text-sm ${full ? "min-w-[1330px]" : "min-w-[1180px]"}`}>
            {full ? (
              <colgroup>
                <col style={{ width: 140 }} /><col style={{ width: 124 }} /><col style={{ width: 96 }} /><col style={{ width: 100 }} /><col style={{ width: 64 }} />
                <col style={{ width: 88 }} /><col style={{ width: 44 }} /><col style={{ width: 114 }} /><col style={{ width: 116 }} /><col style={{ width: 200 }} /><col style={{ width: 140 }} /><col style={{ width: 104 }} />
              </colgroup>
            ) : (
              <colgroup>
                {/* Shimmie 9/24: on laptop screens the fixed columns ate the Company column
                    and Sub-status drew over the name. Company now has a real minimum and the
                    table scrolls sideways instead of overlapping. */}
                <col style={{ minWidth: 240 }} /><col style={{ width: 200 }} /><col style={{ width: 160 }} /><col style={{ width: 170 }} /><col style={{ width: 240 }} /><col style={{ width: 170 }} />
              </colgroup>
            )}
            <thead>
              <tr className="bg-gray-50 text-xs text-gray-500 text-left">
                <th className="px-2 py-2 font-medium">Company</th>
                {full && <th className="px-2 py-2 font-medium" title="Sector: Skincare, Nutra, Pharma/OTC... Set it here; filter with the Sector dropdown above. Status moved into the expanded row.">Sector</th>}
                {full && <th className="px-2 py-2 font-medium">Product</th>}
                <th className="px-2 py-2 font-medium" title="Your own manual sub-status — the Status column is the derived one">Sub-status</th>
                {full && <th className="px-2 py-2 font-medium">Volume</th>}
                <th className="px-2 py-2 font-medium">Owner</th>
                {full && <th className="px-2 py-2 font-medium">Pri</th>}
                {full && <th className="px-2 py-2 font-medium" title="Where the outbound agent is in its email sequence, and the switch to keep it away from this lead">Outreach</th>}
                
                <th className="px-2 py-2 font-medium whitespace-nowrap" title="Set a follow-up date and Godzilla emails the owner every morning until it's marked done">Follow-up</th>
                <th className="px-2 py-2 font-medium whitespace-nowrap" title="Suggested next step, computed only from the rep's own notes on this lead. Refreshes when a note is saved; ↻ recomputes now.">Next task</th>
                {full && <th className="px-2 py-2 font-medium">Notes</th>}
                <th className="sticky right-0 z-20 bg-gray-50 px-3 py-2 font-medium text-right shadow-[-6px_0_6px_-4px_rgba(0,0,0,0.08)]">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.slice(0, shown).map((l) => (
                <Fragment key={l.id}>
                <tr className="border-t border-gray-100 align-middle">
                  <td className="px-2 py-2">
                    <button onClick={() => setExpanded(expanded === l.id ? null : l.id)} className="flex items-center gap-1.5 text-left group">
                      <ChevronRight className={`h-3.5 w-3.5 text-gray-400 transition-transform ${expanded === l.id ? "rotate-90" : ""}`} />
                      <span>
                        <span className="font-medium text-gray-900 group-hover:text-brand-700">{l.companyName}</span>
                        {l.origin === "inbound" && l.pipelineStage === "LEAD" && !quoteIsOut(l) && (() => { const w = waitBadge(l.createdAt, nowTick); return w ? <span className={`ml-1.5 rounded px-1 text-[10px] font-semibold tabular-nums ${w.cls}`} title={w.title}>waiting {w.text}</span> : null; })()}
                        {l.asi && <span className="ml-1.5 rounded bg-violet-100 px-1 text-[10px] font-semibold text-violet-800" title="ASI account: Denise handles it">ASI</span>}
                        {l.tier && <span className={`ml-1.5 rounded px-1 text-[10px] font-semibold ${l.tier === 1 ? "bg-emerald-100 text-emerald-800" : l.tier === 2 ? "bg-sky-100 text-sky-800" : "bg-gray-100 text-gray-600"}`} title="Account tier">T{l.tier}</span>}
                        {(() => { const fb = fitBadge(l.profileFit); return fb ? <span className={`ml-1.5 rounded px-1 text-[10px] font-semibold ${fb[1]}`} title="From the Company profile research">{fb[0]}</span> : null; })()}
                        {(() => { const vb = verdictBadge(l.verifyVerdict); return vb ? <span className={`ml-1.5 rounded px-1 text-[10px] font-semibold ${vb.cls}`} title={vb.hint}>{vb.label}</span> : null; })()}
                        {/inc\s*5/i.test(l.tags || "") && <span className="ml-1.5 rounded bg-indigo-100 px-1 text-[10px] font-semibold text-indigo-800" title="Inc. 5000 honoree">Inc 5000</span>}
                        {isNewLead(l) && (l as any).source !== "customer_list" && <span className="ml-1.5 rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-800" title={`Added ${fmtDay(l.createdAt!)}. New for 7 days: get a number on it.`}>New</span>}
                        {(() => { const d = dueState(l); if (!d || !l.followUpAt) return l.endMarket ? <span className="block text-xs text-gray-400">{l.endMarket}</span> : null;
                          return <span className={`flex items-center gap-2 text-xs ${d === "due" ? "text-amber-600 font-medium" : "text-gray-400"}`}>
                            <span>{d === "due" ? "● Follow up due" : `Follow-up ${fmtDay(l.followUpAt)}`}</span>
                            {d === "due" && <button onClick={(e) => { e.stopPropagation(); patch(l.id, "followUpDoneAt", new Date().toISOString()); }} className="text-green-600 hover:underline" title="Mark this follow-up done">✓ done</button>}
                          </span>; })()}
                      </span>
                    </button>
                    {!full && l.mode === "needs_you" && <div className="mt-1"><ModeChip l={l} /></div>}
                  </td>
                  {full && (<td className="px-2 py-2">
                    {/* Sector (Benjy 9/17): the old Status column moved into the
                        expanded row. The Co-Manufacturer tag rides along. */}
                    {(() => {
                      const em = l.endMarket || ""; const isCo = /Co-Manufacturer/.test(em); const base = em.replace(/ · Co-Manufacturer$/, "");
                      const known = INDUSTRY_OPTIONS.includes(base);
                      return (
                        <div className="flex flex-col gap-0.5">
                          <select className={selCls} value={known ? base : (base ? "__other" : "")} onChange={(e) => { const v = e.target.value === "__other" ? base : e.target.value; patch(l.id, "endMarket", v + (isCo ? " · Co-Manufacturer" : "")); }}>
                            <option value="">—</option>
                            {INDUSTRY_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                            {!known && base && <option value="__other">{base}</option>}
                          </select>
                          <label className="flex items-center gap-1 text-[10px] text-gray-500" title="Makes product for other brands (CDMO / co-packer)">
                            <input type="checkbox" checked={isCo} onChange={(e) => patch(l.id, "endMarket", base + (e.target.checked ? " · Co-Manufacturer" : ""))} /> co-mfr
                          </label>
                          {l.mode === "needs_you" && <ModeChip l={l} />}
                        </div>
                      );
                    })()}
                  </td>)}
                  {full && (<td className="px-2 py-2">
                    <select className={selCls} value={l.productCategory || ""} onChange={(e) => patch(l.id, "productCategory", e.target.value)}>
                      <option value="">—</option>
                      {PRODUCTS.map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </td>)}
                    <td className="px-2 py-2">
                      <select className={selCls} value={l.stage || ""} onChange={(e) => patch(l.id, "stage", e.target.value)}>
                        <option value="">—</option>
                        {stagesFor(l.pipelineStage).map((s) => <option key={s} value={s}>{s}</option>)}
                        {l.stage && !stagesFor(l.pipelineStage).includes(l.stage) && <option value={l.stage}>{l.stage}</option>}
                      </select>
                    </td>
                    {full && (<td className="px-2 py-2">
                      <Input className="h-8 text-xs" value={l.volume || ""} placeholder="—" onChange={(e) => edit(l.id, "volume", e.target.value)} onBlur={(e) => flush(l.id, "volume", e.target.value)} />
                    </td>)}
                  <td className="px-2 py-2">
                    <select className={selCls} value={l.ownerName || ""} onChange={(e) => patch(l.id, "ownerName", e.target.value)}>
                      <option value="">—</option>
                      {OWNERS.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  </td>
                    {full && (<td className="px-2 py-2">
                      <select className={`${selCls} font-semibold ${priColor(l.priority)}`} value={l.priority || ""} onChange={(e) => patch(l.id, "priority", e.target.value ? Number(e.target.value) : null)}>
                        <option value="">—</option>
                        <option value="1">1</option><option value="2">2</option><option value="3">3</option>
                      </select>
                    </td>)}
                    {full && (<td className="px-2 py-2">
                      {l.outreachStatus && OUTREACH[l.outreachStatus]
                        ? <span className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[11px] ${OUTREACH[l.outreachStatus].cls}`}>{OUTREACH[l.outreachStatus].label}</span>
                        : <OutreachIdle l={l} />}
                      {l.outreachNextAt && ["intro_sent", "followup_1", "followup_2"].includes(l.outreachStatus || "") && (
                        <span className="block text-[10px] text-gray-400">next {fmtShort(l.outreachNextAt)}</span>
                      )}
                      <label className="mt-0.5 flex items-center gap-1 text-[10px] text-gray-400" title="Don't email (agent) — check to keep the outbound agent away from this lead">
                        <input type="checkbox" className="h-3 w-3" checked={!!l.agentHold}
                          onChange={(e) => { const v = e.target.checked; setLeads((p) => p.map((x) => x.id === l.id ? { ...x, agentHold: v } : x)); patch(l.id, "agentHold", v); }} />
                        agent skip
                      </label>
                    </td>)}
                  {/* Follow-up scheduling, right in the row. Customers get
                      chased for reorders and reprints as much as leads do, and
                      burying the date picker in the expanded panel made it look
                      like the feature didn't exist here (Benjy 8/6). */}
                    <td className="px-2 py-2 whitespace-nowrap align-top">
                      {l.followUpDoneAt ? (
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] text-green-700">Done {fmtShort(l.followUpDoneAt)}</span>
                          <button onClick={() => patch(l.id, "followUpDoneAt", null)} className="text-[11px] text-brand-600 hover:underline">new date</button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <Input type="date" className="h-8 w-[6.6rem] text-xs"
                            value={l.followUpAt ? l.followUpAt.slice(0, 10) : ""}
                            onChange={(e) => patch(l.id, "followUpAt", e.target.value || null)}
                            title="Emails the owner every morning until marked done" />
                          {l.followUpAt && (
                            <button onClick={() => patch(l.id, "followUpDoneAt", new Date().toISOString())}
                              title="Mark this follow-up done" className="text-[11px] font-medium text-green-700 hover:underline">✓</button>
                          )}
                        </div>
                      )}
                      {l.followUpAt && !l.followUpDoneAt && dueState(l) === "due" && (
                        <span className="block text-[11px] text-amber-600">● due</span>
                      )}
                      <span className="block text-[11px] text-gray-400">
                        last touch {l.lastInteraction ? fmtShort(l.lastInteraction) : "—"}
                      </span>
                    </td>
                    <td className="px-2 py-2 align-top"><NextTaskCell l={l} onUpdate={(patchv) => setLeads((p) => p.map((x) => x.id === l.id ? { ...x, ...patchv } : x))} /></td>
                    {full && (<td className="px-2 py-2 align-top">
                      {/* Notes are an append-only timeline now, so this is a
                          preview of the LATEST note (open the row to add one)
                          rather than the stale legacy blob. */}
                      {l.lastNote ? (
                        <>
                          <p className="line-clamp-2 break-words text-xs text-gray-600" title={l.lastNote.body}>{l.lastNote.body}</p>
                          <span className="text-[11px] text-gray-400">{l.lastNote.authorName} · {fmtShort(l.lastNote.createdAt)}</span>
                        </>
                      ) : (
                        <p className="text-xs text-gray-400">No notes yet</p>
                      )}
                    </td>)}
                  <td className="sticky right-0 z-10 bg-white px-3 py-2 text-right whitespace-nowrap shadow-[-6px_0_6px_-4px_rgba(0,0,0,0.08)]">
                    {/* One control that reaches every tab (Benjy 8/7). The old
                        per-tab buttons meant a record could only move where
                        that particular screen allowed, so e.g. a prospect that
                        later filled in the website form had no way to reach
                        Inbound. */}
                    <div className="flex items-center justify-end gap-2">
                      <select
                        className="h-8 w-[80px] rounded-md border border-gray-300 bg-white px-1 text-xs text-gray-700 hover:bg-gray-50 focus:border-brand-500 focus:outline-none"
                        value=""
                        title="Move this record to another tab"
                        onChange={(e) => { const v = e.target.value; e.currentTarget.value = ""; if (v) moveToTab(l, v); }}
                      >
                        <option value="">Move to…</option>
                        {STAGES.filter((t) => t.key !== tabKeyOf(l)).map((t) => (
                          <option key={t.key} value={t.key}>{t.label}</option>
                        ))}
                      </select>
                      {l.pipelineStage === "CUSTOMER" && (l.companyId
                        ? <Link href={`/dashboard/customers/${l.companyId}#jobs`} title="Open, past and current jobs for this customer" className="text-xs text-brand-600 hover:underline inline-flex items-center gap-1"><Link2 className="h-3 w-3" />Jobs</Link>
                        : <button onClick={() => convert(l.id)} className="text-xs text-brand-600 hover:underline">Link customer</button>)}
                    </div>
                  </td>
                </tr>
                {expanded === l.id && (
                  <tr key={l.id + "-x"} className="bg-gray-50/70 border-t border-gray-100">
                    <td colSpan={full ? 12 : 6} className="px-4 py-3">
                      {/* Shimmie 9/24: a New Lead can't take notes, contacts or enrichment
                          until the rep says where it stands. Server enforces; this explains,
                          at the TOP so it's the first thing seen (Benjy 9/28). */}
                      {l.origin === "prospecting" && l.stage === STAGE_LEAD[0] && (
                        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                          <span><strong>Still "New Lead (Not contacted)".</strong> Before adding notes, contacts or details, set where it stands:</span>
                          <select className={`${selCls} h-7 w-auto`} value="" onChange={async (e) => {
                            const v = e.target.value; if (!v) return;
                            await patch(l.id, "stage", v);
                            // Anything the rep typed while gated is still in the boxes: save it now.
                            const gated = Object.keys(fieldErr).filter((k) => k.startsWith(`${l.id}:`) && /New Lead/.test(fieldErr[k]));
                            for (const k of gated) { const f = k.slice(l.id.length + 1); const cur = leads.find((x) => x.id === l.id) as any; if (cur && cur[f] !== undefined) await savePut({ id: l.id, [f]: cur[f] }); }
                            if (gated.length) setFieldErr((p) => { const n = { ...p }; for (const k of gated) delete n[k]; return n; });
                          }}>
                            <option value="">Choose sub-status…</option>
                            {STAGE_LEAD.slice(1).map((s) => <option key={s} value={s}>{s}</option>)}
                          </select>
                        </div>
                      )}
                      {/* Status (moved out of the table, Benjy 9/17): who's driving
                          it and where it stands, the lead-type switch, stalled flag. */}
                      <div className="mb-3 rounded-md border border-gray-200 bg-white px-3 py-2">
                        <div className="mb-1 text-xs font-medium text-gray-500">Status</div>
                        <div className="flex flex-wrap items-center gap-3">
                      <ModeChip l={l} />
                      {/* Plain-English stage. Raw internal statuses live only in the tooltip. */}
                      <span className="text-xs text-gray-700" title={`raw: agentStatus=${l.agentStatus || "—"} · outreachStatus=${l.outreachStatus || "—"} · stage=${l.stage || "—"}`}>{l.stageLabel}</span>
                      {/* Same escape hatch as the daily email: clear it from the
                          to-do list without having to move the lead (Benjy 8/6). */}
                      {l.mode === "needs_you" && (
                        <button type="button" onClick={() => markHandled(l)} title="Take it off the daily reminder email. The lead stays open — only the nag stops."
                          className="w-fit text-[11px] text-green-700 hover:underline">✓ I&apos;ve got this</button>
                      )}
                      {/* Won it? Hand it to Customer Service with Mary's estimate (Benjy 11/17). */}
                      {/* Prototypes happen while quoting (Benjy 11/18): ask Todd from the lead. */}
                      {protoByLead[l.id] && (
                        <a href={`/dashboard/prototypes?open=${protoByLead[l.id].id}`} className={`w-fit max-w-[16rem] rounded-md px-2 py-1 text-[11px] ${protoByLead[l.id].status === "ready" ? "bg-emerald-100 font-medium text-emerald-800" : "bg-gray-100 text-gray-700"}`}>
                          Prototype {protoByLead[l.id].number}: {protoWhere(protoByLead[l.id])}
                        </a>
                      )}
                      {l.pipelineStage !== "LOST" && (
                        <a href={`/dashboard/prototypes?new=1&leadId=${encodeURIComponent(l.id)}&customer=${encodeURIComponent(l.companyName || "")}`}
                          className="w-fit rounded-md border border-brand-300 px-2 py-1 text-[11px] font-medium text-brand-700 hover:bg-brand-50">Ask Todd for a prototype</a>
                      )}
                      {(l.pipelineStage === "QUALIFIED" || l.pipelineStage === "CUSTOMER") && (
                        <a href={`/dashboard/csr-queue?handoff=1&leadId=${encodeURIComponent(l.id)}${(l as any).companyId ? `&companyId=${encodeURIComponent((l as any).companyId)}` : ""}&customer=${encodeURIComponent(l.companyName || "")}&contact=${encodeURIComponent(l.contactName || "")}&email=${encodeURIComponent(l.contactEmail || "")}`}
                          className="w-fit rounded-md bg-brand-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-brand-700">Won it? Send to CSR</a>
                      )}
                      {l.flex && l.pipelineStage !== "CUSTOMER" && (
                        <button type="button" disabled={pricing === l.id} onClick={() => flexPrice(l)}
                          className="w-fit rounded-md bg-emerald-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-800 disabled:opacity-60">
                          {pricing === l.id ? "Pricing..." : "Price it on FlexPack and email me"}</button>
                      )}
                      {l.flex && l.flexQuoted && l.pipelineStage !== "CUSTOMER" && (
                        <button type="button" onClick={() => setRequote(l)}
                          className="w-fit rounded-md border border-emerald-700 px-2 py-1 text-[11px] font-medium text-emerald-800 hover:bg-emerald-50">Requote</button>
                      )}
                      {/* Mark as spam (Benjy 12/7/26): Lost + Jessica blocked, for every lead from this email, and future forms from it. */}
                      {l.pipelineStage !== "CUSTOMER" && (l.stage === "Spam"
                        ? <button type="button" onClick={() => setSpam(l, false)}
                            className="w-fit rounded-md border border-gray-300 px-2 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50">Not spam</button>
                        : <button type="button" onClick={() => setSpam(l, true)}
                            className="w-fit rounded-md border border-red-300 px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50">Mark as spam</button>)}
                      {/* Outreach + agent skip live here too (Benjy 9/23): the
                          Summary view hides the Outreach column, and the skip
                          switch must never be more than one click away. */}
                      <span className="inline-flex items-center gap-2 rounded-md border border-gray-200 bg-gray-50 px-2 py-1">
                        <span className="text-[11px] text-gray-500">Outreach agent:</span>
                        {l.outreachStatus && OUTREACH[l.outreachStatus]
                          ? <span className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[11px] ${OUTREACH[l.outreachStatus].cls}`}>{OUTREACH[l.outreachStatus].label}</span>
                          : <OutreachIdle l={l} />}
                        <label className={`flex items-center gap-1 text-[11px] ${l.agentHold ? "text-amber-700 font-medium" : "text-gray-600"}`} title="Don't email (agent) — check to keep the outbound agent away from this lead">
                          <input type="checkbox" className="h-3.5 w-3.5" checked={!!l.agentHold}
                            onChange={(e) => { const v = e.target.checked; setLeads((p) => p.map((x) => x.id === l.id ? { ...x, agentHold: v } : x)); patch(l.id, "agentHold", v); }} />
                          agent skip
                        </label>
                      </span>
                    <select
                      value={l.leadType}
                      onChange={(e) => setLeadType(l.id, e.target.value as LeadType)}
                      title="Where this lead came from — set it yourself; auto-detected until you do"
                      className={`mt-0.5 w-fit cursor-pointer rounded border px-1 py-0 text-[10px] ${TYPE_BADGE[l.leadType]}`}
                    >
                      {(Object.keys(TYPE_LABELS) as LeadType[]).map((k) => (
                        <option key={k} value={k}>{INBOUND_TYPES.has(k) ? "↓ " : k === "cold" ? "↑ " : ""}{TYPE_LABELS[k]}</option>
                      ))}
                    </select>
                      {l.stalled && <span className="text-[11px] text-red-500" title="No next action scheduled and untouched for 3+ days">⚠ Stalled</span>}
                      <label className="inline-flex items-center gap-1 text-[11px] text-gray-500" title="Account tier (Benjy 10/18): 1 = biggest fish, 3 = small. Not urgency; that's Pri.">Tier
                        <select className={`${selCls} h-7 w-auto`} value={l.tier ?? ""} onChange={(e) => patch(l.id, "tier", e.target.value ? Number(e.target.value) : null)}>
                          <option value="">—</option><option value="1">1</option><option value="2">2</option><option value="3">3</option>
                        </select>
                      </label>
                        </div>
                      </div>
                      {/* Benjy 12/2/26: the customer's jobs get their own strip, one click to the customer page */}
                      {l.pipelineStage === "CUSTOMER" && l.companyId && (
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-3 rounded-md border border-brand-200 bg-brand-50/60 px-3 py-2">
                          <div><span className="text-sm font-semibold text-gray-900">Jobs</span><span className="ml-2 text-xs text-gray-600">Open and past jobs for this customer, with dates and prices.</span></div>
                          <Link href={`/dashboard/customers/${l.companyId}#jobs`} className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700">View jobs</Link>
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-3">
                        {/* Company name is editable here (Albert via Benjy 10/6): typos and renamed companies. */}
                        {([["companyName", "Company name"], ["website", "Website"], ["city", "City"]] as const).map(([f, label]) => {
                          // A phone number in the email field means the agent
                          // silently never emails this lead. Catch it here
                          // rather than discovering it weeks later (Shimmie 8/6).
                          const checked = (VALIDATED_FIELDS as readonly string[]).includes(f);
                          const problem = checked ? fieldErr[`${l.id}:${f}`] : undefined;
                          return (
                          <div key={f}>
                            <label className="block text-xs font-medium text-gray-500 mb-1">{label}</label>
                            <Input
                              className={`h-8 text-xs ${problem ? "border-red-400 focus:border-red-500" : ""}`}
                              value={(l as any)[f] || ""}
                              onChange={(e) => {
                                const v = e.target.value;
                                if (checked) {
                                  const msg = validateField(f as FieldName, v);
                                  setFieldErr((p) => ({ ...p, [`${l.id}:${f}`]: msg || "" }));
                                  // Invalid (usually mid-type) → update the box but do NOT
                                  // schedule a save; a half-typed URL/email must never be
                                  // committed and bounced back as a failure (Benjy 8/12).
                                  if (msg) { setLocal(l.id, f, v); cancelPending(l.id, f); return; }
                                }
                                edit(l.id, f, v);
                              }}
                              onBlur={(e) => {
                                const v = e.target.value;
                                if (!checked) { flush(l.id, f, v); return; }
                                const msg = validateField(f as FieldName, v);
                                setFieldErr((p) => ({ ...p, [`${l.id}:${f}`]: msg || "" }));
                                // Never persist a value we just told them is wrong.
                                if (msg) { cancelPending(l.id, f); return; }
                                const clean = normalizeField(f as FieldName, v);
                                if (clean !== v) setLocal(l.id, f, clean);
                                flush(l.id, f, clean);
                              }}
                            />
                            {problem && <p className="mt-1 text-[11px] text-red-600">{problem}</p>}
                          </div>
                          );
                        })}
                        <div>
                          <label className="block text-xs font-medium text-gray-500 mb-1">State <span className="font-normal text-gray-400">— sets the region + the agent's geography angle</span></label>
                          <select className={selCls} value={(l.state || "").trim().toUpperCase()} onChange={(e) => patch(l.id, "state", e.target.value)}>
                            <option value="">—</option>
                            {US_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
                          </select>
                          <p className="mt-1 text-[11px] text-gray-400">Region: {l.region}</p>
                        </div>
                        <div>
                          <div className="flex items-center gap-2 mb-1">
                            <label className="block text-xs font-medium text-gray-500">Follow-up</label>
                            {l.followUpDoneAt
                              ? <span className="inline-flex items-center rounded-full border border-green-200 bg-green-50 px-2 py-0.5 text-[11px] text-green-700">Done {fmtShort(l.followUpDoneAt)}</span>
                              : l.followUpAt
                                ? (dueState(l) === "due"
                                    ? <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-700">Outstanding</span>
                                    : <span className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] text-blue-700">Scheduled</span>)
                                : null}
                          </div>
                          {l.followUpDoneAt ? (
                            <div className="flex items-center gap-2">
                              <span className="text-xs text-gray-500">Completed. </span>
                              <button onClick={() => patch(l.id, "followUpDoneAt", null)} className="text-xs text-brand-600 hover:underline">Reopen / set new date</button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <Input type="date" className="h-8 text-xs" value={l.followUpAt ? l.followUpAt.slice(0, 10) : ""} onChange={(e) => patch(l.id, "followUpAt", e.target.value || null)} title="Set or reschedule the follow-up date" />
                              {l.followUpAt && <button onClick={() => patch(l.id, "followUpDoneAt", new Date().toISOString())} className="whitespace-nowrap rounded-md border border-green-300 bg-green-50 px-2.5 py-1.5 text-xs font-medium text-green-700 hover:bg-green-100">✓ Done</button>}
                            </div>
                          )}
                          <p className="mt-1 text-[11px] text-gray-400">{l.followUpDoneAt ? "The lead stays open; only the follow-up is cleared." : "Emails the owner every morning until marked done. Change the date to reschedule."}</p>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-gray-500 mb-1">Reminder note</label>
                          <div className="flex items-start gap-2">
                            <Input className="h-8 text-xs" value={l.followUpNote || ""} placeholder="e.g. Call Reid about the carton specs" onChange={(e) => edit(l.id, "followUpNote", e.target.value)} onBlur={(e) => flush(l.id, "followUpNote", e.target.value)} />
                            {/* Voice (Benjy 10/12): spoken reminder -> one clean line, saved straight away. */}
                            <DictateButton mode="reminder" company={l.companyName} className="shrink-0 pt-1" onResult={(t) => { edit(l.id, "followUpNote", t); flush(l.id, "followUpNote", t); }} />
                          </div>
                        </div>
                        {/* Contacts (Shimmie 9/23) replace the six loose contact
                            fields and the numbers scratchpad. Contact #1 still
                            feeds the agents through the legacy fields (server sync). */}
                        <LeadContacts leadId={l.id} contacts={l.contacts || []}
                          onChange={(contacts) => setLeads((p) => p.map((x) => x.id === l.id ? { ...x, contacts,
                            contactName: contacts[0]?.name || null, contactEmail: contacts[0]?.email || null, contactPhone: contacts[0]?.phone || null,
                            contactName2: contacts[1]?.name || null, contactEmail2: contacts[1]?.email || null } : x))} />
                        {(l.outreachStatus || l.outreachLog) && (
                          <div className="sm:col-span-3 rounded-md border border-gray-200 bg-white p-3">
                            <div className="flex flex-wrap items-center gap-2 mb-2">
                              <span className="text-xs font-medium text-gray-500">Outbound agent</span>
                              {l.outreachStatus && OUTREACH[l.outreachStatus] && <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs ${OUTREACH[l.outreachStatus].cls}`}>{OUTREACH[l.outreachStatus].label}</span>}
                              {l.outreachNextAt && ["intro_sent", "followup_1"].includes(l.outreachStatus || "") && <span className="text-xs text-gray-400">next action {fmtShort(l.outreachNextAt)}</span>}
                              {l.outreachTo && ["intro_sent", "followup_1"].includes(l.outreachStatus || "") && <span className="text-xs text-gray-400">· emailing {l.outreachTo}</span>}
                              {(() => { let n = 0; try { n = (JSON.parse(l.outreachEmailed || "[]") as any[]).length; } catch { /* ignore */ } return n > 1 ? <span className="text-xs text-gray-400">· {n} contacts emailed</span> : null; })()}
                            </div>
                            <ol className="space-y-1 text-xs text-gray-600">
                              {(() => { let a: any[] = []; try { a = l.outreachLog ? JSON.parse(l.outreachLog) : []; } catch { /* ignore */ } return a.slice().reverse().map((e: any, i: number) => (<li key={i} className="flex gap-2"><span className="text-gray-400 tabular-nums w-12 shrink-0">{fmtShort(e.at)}</span><span>{e.event}</span></li>)); })()}
                              {!l.outreachLog && <li className="text-gray-400">No agent activity yet.</li>}
                            </ol>
                          </div>
                        )}
                        {/* Email from inside the lead (Benjy 9/24): sent as the rep, replies come back here. */}
                        <LeadEmail leadId={l.id} companyName={l.companyName} product={l.productCategory} contacts={(l.contacts || []).map((c) => ({ name: c.name, email: c.email }))}
                          onSent={() => setLeads((p) => p.map((x) => x.id === l.id ? { ...x, lastInteraction: new Date().toISOString(), stalled: false } : x))} />
                        {/* Account overview (Shimmie 9/24): one click, written from the notes. */}
                        <AccountSummary l={l} onUpdate={(patchv) => setLeads((p) => p.map((x) => x.id === l.id ? { ...x, ...patchv } : x))} />
                        {/* Company profile (Simon 12/7/26): web research on the brand. */}
                        <CompanyProfile leadId={l.id} onFit={(fit) => setLeads((p) => p.map((x) => x.id === l.id ? { ...x, profileFit: fit, profileStatus: "done" } : x))} />
                        {/* Free verification (Simon 12/7/26): website, email domain, FDA, NIH labels, Sunbiz link. */}
                        <LeadVerify leadId={l.id} onChange={(patchv) => setLeads((p) => p.map((x) => x.id === l.id ? { ...x, ...patchv } : x))} />
                        <div className="sm:col-span-3">
                          <label className="block text-xs font-medium text-gray-500 mb-1">Notes <span className="font-normal text-gray-400">— each note is saved with your name and time; type @ to tag someone</span></label>
                          {/* Do NOT refetch the list here. Saving a note stamps
                              lastInteraction, and leads are ordered by it — a
                              reload re-sorted the row out from under whoever
                              just typed, so they lost their place and had to
                              find the lead again (Benjy 8/6). Patch the one row
                              locally instead; the new order shows up on the
                              next natural refresh. */}
                          <NotesTimeline
                            leadId={l.id}
                            company={l.companyName}
                            onPosted={() => setLeads((p) => p.map((x) => x.id === l.id
                              ? { ...x, lastInteraction: new Date().toISOString(), stalled: false }
                              : x))}
                          />
                        </div>
                        {/* Artwork / dielines / specs collected during the chase.
                            These follow the account downstream — see AttachmentPanel. */}
                        <div className="sm:col-span-3">
                          <AttachmentPanel scope={{ leadId: l.id, companyId: l.companyId || undefined }} title="Files (artwork, dielines, specs)" />
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
                </Fragment>
              ))}
              {visible.length > shown && <tr><td colSpan={full ? 12 : 6} className="px-3 py-3 text-center text-sm"><button type="button" onClick={() => setShown(visible.length)} className="text-brand-600 hover:underline">Showing {shown} of {visible.length.toLocaleString()}. Show all</button> <span className="text-gray-400">(or search / filter to narrow it down)</span></td></tr>}
              {visible.length === 0 && <tr><td colSpan={full ? 12 : 6} className="px-3 py-10 text-center text-gray-400">{q ? "No matches." : "Nothing in this stage yet."}</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>

      {showImport && <ImportLeads owners={OWNERS} defaultOwner={me ? me.charAt(0).toUpperCase() + me.slice(1) : "TBD"} onClose={() => setShowImport(false)} onDone={() => { setActive("PROSPECTING"); load(); }} />}
      {showAdd && <AddLeadModal initialTab={active} onClose={() => setShowAdd(false)} onSaved={(tab) => { setShowAdd(false); setActive(tab); load(); }} />}
    </div>
  );
}

// Requote (Benjy 12/23/26): paste the customer's email, see what the AI understood, then price it.
// The price is emailed to the salesperson. Nothing goes to the customer from here.
function RequoteModal({ lead, onClose, onDone }: { lead: Lead; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"" | "read" | "price">("");
  const [err, setErr] = useState("");
  const [got, setGot] = useState<any | null>(null);
  const [done, setDone] = useState("");
  const call = async (step: "read" | "price") => {
    setBusy(step); setErr("");
    try {
      const r = await fetch("/api/leads/flex-requote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: lead.id, text, step, ...(step === "price" ? got : {}) }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErr(j.error || "Something went wrong. Try again.");
      else if (step === "read") setGot(j);
      else setDone(j.message || "Sent.");
    } catch { setErr("Something went wrong. Try again."); } finally { setBusy(""); }
  };
  const List = ({ title, items, tone }: { title: string; items?: string[]; tone?: string }) => (items && items.length ? (
    <div><div className={`text-xs font-semibold ${tone || "text-gray-700"}`}>{title}</div><ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-gray-800">{items.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
  ) : null);
  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/50" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={onClose}>
        <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-lg bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-start justify-between gap-3">
            <div><h2 className="font-semibold text-gray-900">Requote: {lead.companyName}</h2><p className="text-xs text-gray-500">Paste what the customer sent. The new price is emailed to you. Nothing goes to the customer.</p></div>
            <button type="button" onClick={onClose} className="text-sm text-gray-400 hover:text-gray-600" aria-label="Close">Close</button>
          </div>
          {done ? (
            <div className="mt-4 space-y-3"><p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">{done}</p><button type="button" onClick={onDone} className="rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white">Done</button></div>
          ) : !got ? (
            <div className="mt-4 space-y-3">
              <label className="block text-sm font-medium text-gray-700" htmlFor="rq-text">The customer&apos;s email</label>
              <textarea id="rq-text" autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={9} placeholder="Paste the customer's email here" className="w-full rounded-md border border-gray-300 p-2 text-sm focus:border-emerald-600 focus:outline-none" />
              {err && <p className="text-sm text-red-600" role="alert">{err}</p>}
              <button type="button" disabled={!!busy || text.trim().length < 15} onClick={() => call("read")} className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50">{busy === "read" ? "Reading..." : "Read it"}</button>
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <p className="text-sm font-medium text-gray-900">Here is what I understood</p>
              <List title="What changed" items={got.changes} />
              <List title="Will price" items={got.lines} tone="text-emerald-800" />
              {!got.lines?.length && <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">Can&apos;t price it yet. {got.cannot}</p>}
              <List title="Still needed from the customer" items={got.missing} tone="text-amber-800" />
              <List title="I assumed" items={got.assumptions} />
              <List title="Asked for, not in the price" items={got.notInPrice} />
              <List title="Couldn't price" items={got.lines?.length ? got.errors : []} tone="text-red-700" />
              <List title="They also asked (not a price, answer these yourself)" items={got.questions} />
              {err && <p className="text-sm text-red-600" role="alert">{err}</p>}
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" disabled={!!busy || !got.lines?.length} onClick={() => call("price")} className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50">{busy === "price" ? "Pricing..." : "Price it and email me"}</button>
                <button type="button" disabled={!!busy} onClick={() => { setGot(null); setErr(""); }} className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50">That&apos;s not right, go back</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function AddLeadModal({ initialTab, onClose, onSaved }: { initialTab: string; onClose: () => void; onSaved: (tab: string) => void }) {
  // Benjy 9/22 ("I just added Anagen under Qualified and it doesn't show
  // anywhere"): the form always saved into Prospecting. It now lands in the tab
  // you're on (changeable here) and the page jumps to that tab afterwards.
  const [form, setForm] = useState({ companyName: "", endMarket: "", productCategory: "Folding Carton", website: "", city: "", state: "", contactName: "", contactEmail: "", ownerName: "Benjy", priority: "1", stage: initialTab === "INBOUND" || initialTab === "PROSPECTING" ? STAGE_LEAD[0] : "", tab: STAGES.some((s) => s.key === initialTab) ? initialTab : "PROSPECTING" });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [dupes, setDupes] = useState<{ leads: any[]; companies: any[]; quotes: any[] } | null>(null);
  const [dupBlock, setDupBlock] = useState(false);
  const upd = (k: string, v: string) => setForm((p) => ({ ...p, [k]: v }));

  // Triangulation — check for existing records as they type the company name.
  useEffect(() => {
    const name = form.companyName.trim();
    if (name.length < 2) { setDupes(null); return; }
    const t = setTimeout(() => {
      fetch(`/api/leads?check=${encodeURIComponent(name)}`).then((r) => r.json()).then(setDupes).catch(() => {});
    }, 350);
    return () => clearTimeout(t);
  }, [form.companyName]);

  // Geography is mandatory on new leads (Benjy 8/2) — the server enforces it too.
  const geoMissing = !form.city.trim() || !form.state;
  const canSave = !!form.companyName.trim() && !geoMissing;

  const save = async (allowDuplicate = false) => {
    if (!canSave) return;
    setSaving(true); setErr(null); setDupBlock(false);
    try {
      const target = STAGES.find((s) => s.key === form.tab) || STAGES[1];
      const { tab, ...rest } = form;
      const payload = { ...rest, pipelineStage: target.stage, ...(tab === "INBOUND" ? { originOverride: "inbound" } : {}), ...(allowDuplicate ? { allowDuplicate: true } : {}) };
      const res = await fetch("/api/leads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setErr(d.error || "Could not save that lead.");
        setDupBlock(d.code === "duplicate");
        setSaving(false);
        return;
      }
    } catch {
      setErr("Could not reach the server — the lead was not saved.");
      setSaving(false);
      return;
    }
    setSaving(false);
    onSaved(form.tab);
  };

  const hasDupes = dupes && (dupes.leads.length + dupes.companies.length + dupes.quotes.length > 0);

  return (
    <>
      <div className="fixed inset-0 bg-black/50 z-50" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between mb-4"><h2 className="text-lg font-semibold">Add lead</h2><button onClick={onClose}><X className="h-5 w-5 text-gray-400" /></button></div>
          <div className="space-y-3">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Company *</label>
              <Input value={form.companyName} onChange={(e) => upd("companyName", e.target.value)} placeholder="Company name" />
            </div>
            {hasDupes && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800">
                <div className="flex items-center gap-1.5 font-medium mb-1"><AlertTriangle className="h-3.5 w-3.5" />Possible duplicate</div>
                {dupes!.companies.map((c: any) => <div key={c.id}>{c.isActive === false ? <b>Archived customer{c.archivedReason ? ` (${c.archivedReason})` : " (out of business)"}: {c.name}</b> : <>Already a customer: {c.name}</>}</div>)}
                {dupes!.leads.map((l) => <div key={l.id}>Already in pipeline: {l.companyName} ({l.pipelineStage.toLowerCase()})</div>)}
                {dupes!.quotes.map((qq) => <div key={qq.id}>Has a quote: {qq.quoteNumber} — {qq.customerName}</div>)}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div><label className="block text-sm font-medium text-gray-700 mb-1">Industry</label>
                <select className={selCls + " h-9 w-full"} value={form.endMarket.replace(/ · Co-Manufacturer$/, "")} onChange={(e) => upd("endMarket", e.target.value + (/Co-Manufacturer/.test(form.endMarket) ? " · Co-Manufacturer" : ""))}>
                  <option value="">— pick —</option>
                  {INDUSTRY_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
                <label className="mt-1 flex items-center gap-2 text-xs text-gray-600"><input type="checkbox" checked={/Co-Manufacturer/.test(form.endMarket)} onChange={(e) => upd("endMarket", form.endMarket.replace(/ · Co-Manufacturer$/, "") + (e.target.checked ? " · Co-Manufacturer" : ""))} /> Co-manufacturer / CDMO (makes for other brands)</label>
              </div>
              <div><label className="block text-sm font-medium text-gray-700 mb-1">Product</label>
                <select className={selCls + " h-9"} value={form.productCategory} onChange={(e) => upd("productCategory", e.target.value)}>{PRODUCTS.map((p) => <option key={p}>{p}</option>)}</select>
              </div>
              <div><label className="block text-sm font-medium text-gray-700 mb-1">Add to</label>
                <select className={selCls + " h-9"} value={form.tab} onChange={(e) => { const t = e.target.value; setForm((p) => ({ ...p, tab: t, stage: t === "INBOUND" || t === "PROSPECTING" ? (STAGE_LEAD.includes(p.stage) ? p.stage : STAGE_LEAD[0]) : (STAGE_LEAD.includes(p.stage) ? "" : p.stage) })); }}>
                  {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
              </div>
              <div><label className="block text-sm font-medium text-gray-700 mb-1">Owner</label>
                <select className={selCls + " h-9"} value={form.ownerName} onChange={(e) => upd("ownerName", e.target.value)}>{OWNERS.map((o) => <option key={o}>{o}</option>)}</select>
              </div>
              <div><label className="block text-sm font-medium text-gray-700 mb-1">Priority</label>
                <select className={selCls + " h-9"} value={form.priority} onChange={(e) => upd("priority", e.target.value)}><option value="1">1</option><option value="2">2</option><option value="3">3</option></select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">City *</label>
                <Input value={form.city} onChange={(e) => upd("city", e.target.value)} placeholder="e.g. Tampa" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">State *</label>
                <select className={selCls + " h-9"} value={form.state} onChange={(e) => upd("state", e.target.value)}>
                  <option value="">Select…</option>
                  {US_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
            </div>
            {geoMissing && <p className="text-xs text-amber-700">City and state are required — the pipeline is filtered and routed by geography.</p>}
            <div className="grid grid-cols-2 gap-3">
              <div><label className="block text-sm font-medium text-gray-700 mb-1">Website</label><Input value={form.website} onChange={(e) => upd("website", e.target.value)} /></div>
              <div><label className="block text-sm font-medium text-gray-700 mb-1">Contact</label><Input value={form.contactName} onChange={(e) => upd("contactName", e.target.value)} /></div>
            </div>
            {err && <p className="rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">{err}{dupBlock && <> Open that lead instead, or <button type="button" className="underline font-medium" onClick={() => save(true)}>add it anyway</button>.</>}</p>}
            <div className="flex gap-2 pt-2"><Button variant="outline" className="flex-1" onClick={onClose}>Cancel</Button><Button className="flex-1" onClick={() => save()} disabled={saving || !canSave}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add lead"}</Button></div>
          </div>
        </div>
      </div>
    </>
  );
}
