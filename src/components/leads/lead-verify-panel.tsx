"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { VERDICTS, type Check, type Verdict, type Verification } from "@/lib/lead-verify-shared";

// Verification on the lead (Simon 12/7/26; Benjy: free sources only, no AI).
export const verdictBadge = (v: string | null | undefined) => (v && v in VERDICTS ? VERDICTS[v as Verdict] : null);

const CHECK: Record<Check, [string, string]> = {
  pass: ["Yes", "text-emerald-700"], weak: ["Partly", "text-sky-700"], fail: ["No", "text-red-700"],
  conflict: ["Doesn't match", "text-amber-800"], not_checked: ["Not checked", "text-gray-400"],
};
const FIELD: Record<string, string> = { website: "Website", city: "City", state: "State" };
const day = (s: string) => new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

export function LeadVerify({ leadId, onChange }: { leadId: string; onChange?: (p: { verifyVerdict?: string | null; website?: string | null; city?: string | null; state?: string | null }) => void }) {
  const [d, setD] = useState<{ verdict: string | null; at: string | null; data: Verification | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { fetch(`/api/leads/verify?id=${leadId}`).then((r) => r.json()).then((x) => x.id && setD(x)).catch(() => {}); }, [leadId]);
  const post = async (body: object, what: string) => {
    setBusy(what); setErr(null);
    try {
      const r = await fetch("/api/leads/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: leadId, ...body }) });
      const x = await r.json();
      if (!r.ok) setErr(x.error || "Check failed"); else { setD(x); onChange?.({ verifyVerdict: x.verdict, website: x.website, city: x.city, state: x.state }); }
    } catch { setErr("Could not reach the server"); }
    setBusy(null);
  };
  const v = d?.data, vb = verdictBadge(d?.verdict);
  const w = v?.website;
  const checks: [string, Check][] = v ? [["Website loads", v.checks.website], ["Name on the site", v.checks.nameMatch], ["Email matches the site", v.checks.emailDomain], ["City / state match", v.checks.address]] : [];
  return (
    <div className="sm:col-span-3 rounded-md border border-gray-200 bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-gray-500">Verification{d?.at && <span className="ml-2 font-normal text-gray-400">checked {day(d.at)}</span>}</span>
        <button type="button" onClick={() => post({}, "run")} disabled={!!busy} className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          {busy === "run" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{busy === "run" ? "Checking…" : v ? "Check again" : "Verify company"}
        </button>
      </div>
      {err && <div className="mt-1 text-xs text-red-600">{err}</div>}
      {!v ? (
        <p className="mt-1 text-xs text-gray-400">Free check, no AI: does the website load and carry the company name, does the contact&apos;s email match it, any FDA recalls, supplement labels on file. Takes a few seconds.</p>
      ) : (
        <div className="mt-2 space-y-2 text-sm">
          {vb && <div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${vb.cls}`}>{vb.label}</span><span className="text-xs text-gray-600">{vb.hint}</span></div>}
          <div className="grid gap-x-4 gap-y-1 sm:grid-cols-4">
            {checks.map(([label, c]) => <div key={label}><div className="text-[11px] uppercase tracking-wide text-gray-500">{label}</div><div className={`text-sm font-medium ${CHECK[c][1]}`}>{CHECK[c][0]}</div></div>)}
          </div>
          {v.notes.length > 0 && <ul className="list-disc pl-5 text-xs text-amber-900">{v.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
          {w && w.status > 0 && w.status < 400 && !w.parked && (
            <div className="text-xs text-gray-700 space-y-0.5">
              <div><span className="text-gray-500">Website:</span> <a href={w.finalUrl} target="_blank" rel="noreferrer noopener" className="text-brand-700 hover:underline">{w.finalUrl.replace(/^https?:\/\//, "").replace(/\/$/, "")}</a>{w.foundBy !== "lead" && <span className="text-gray-400"> (found from the {w.foundBy === "email" ? "contact's email" : "company name"})</span>}{w.platform && <span className="text-gray-500"> · {w.platform}</span>}{w.copyrightYear && <span className="text-gray-500"> · © {w.copyrightYear}</span>}</div>
              {w.address && <div><span className="text-gray-500">Address on the site:</span> {w.address}</div>}
              {w.emails.length > 0 && <div><span className="text-gray-500">Company inbox on the site:</span> {w.emails.join(", ")}</div>}
              {w.socials.length > 0 && <div><span className="text-gray-500">Social:</span> {w.socials.map((s) => <a key={s.kind} href={s.url} target="_blank" rel="noreferrer noopener" className="mr-2 text-brand-700 hover:underline">{s.kind}</a>)}</div>}
            </div>
          )}
          {v.proposals.length > 0 && (
            <div className="rounded border border-sky-200 bg-sky-50 px-2 py-1.5 text-xs text-sky-900 space-y-1">
              <div className="font-medium">Found for blank fields (nothing changes until you click):</div>
              {v.proposals.map((p) => (
                <div key={p.field} className="flex flex-wrap items-center gap-2">
                  <span>{FIELD[p.field]}: <b>{p.value}</b></span>
                  <a href={p.source} target="_blank" rel="noreferrer noopener" className="text-sky-700 hover:underline">source</a>
                  <button type="button" disabled={!!busy} onClick={() => post({ accept: p.field }, p.field)} className="rounded border border-sky-300 bg-white px-2 py-0.5 hover:bg-sky-100 disabled:opacity-50">{busy === p.field ? "Saving…" : "Use it"}</button>
                </div>
              ))}
            </div>
          )}
          <div className="grid gap-2 sm:grid-cols-3 text-xs">
            <div><div className="text-[11px] uppercase tracking-wide text-gray-500">FDA recalls</div>
              {v.fda.total === 0 ? <span className="text-gray-700">None found</span> : (
                <ul className="space-y-0.5">{v.fda.recalls.map((r) => <li key={r.number}><a href={r.url} target="_blank" rel="noreferrer noopener" className="text-brand-700 hover:underline">{r.date}</a> <span className="text-gray-600">{r.classification}, {r.status}: {r.reason.slice(0, 90)}</span></li>)}</ul>
              )}
            </div>
            <div><div className="text-[11px] uppercase tracking-wide text-gray-500">Supplement labels (NIH)</div>
              {v.dsld ? v.dsld.total ? <a href={v.dsld.url} target="_blank" rel="noreferrer noopener" className="text-brand-700 hover:underline">{v.dsld.total.toLocaleString()} on file</a> : <span className="text-gray-700">None under this name</span> : <span className="text-gray-400">Not checked</span>}
            </div>
            <div><div className="text-[11px] uppercase tracking-wide text-gray-500">State registration</div>
              {v.registry.searchUrl ? <a href={v.registry.searchUrl} target="_blank" rel="noreferrer noopener" className="text-brand-700 hover:underline">Check on Sunbiz</a> : <span className="text-gray-700">{v.registry.note}</span>}
              {v.registry.searchUrl && <div className="text-gray-400">Active? Officers? One click.</div>}
            </div>
          </div>
          {v.sources.length > 0 && <div className="text-[11px] text-gray-400">Sources, {day(v.checkedAt)}: {v.sources.map((s, i) => <a key={i} href={s.url} target="_blank" rel="noreferrer noopener" className="mr-2 hover:underline">{s.title.length > 36 ? `${s.title.slice(0, 36)}…` : s.title}</a>)}</div>}
        </div>
      )}
    </div>
  );
}
