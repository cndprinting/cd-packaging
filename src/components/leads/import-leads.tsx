"use client";

// Import leads (Simon 12/7/26): a rep brings in their own list from Excel, CSV or a
// Google Sheet, matches the columns, and Godzilla adds the leads (no phone numbers),
// skips anything already in Godzilla, then researches each company on the web.
import { useEffect, useRef, useState } from "react";
import { X, Upload, Loader2, CheckCircle2, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Parsed = { headers: string[]; rows: string[][]; mapping: string[]; fields: [string, string][]; truncated: boolean; phoneColumns: string[] };
type Result = { created: { id: string; companyName: string }[]; skipped: { companyName: string; reason: string }[] };

export function ImportLeads({ owners, defaultOwner, onClose, onDone }: { owners: string[]; defaultOwner: string; onClose: () => void; onDone: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [sheetUrl, setSheetUrl] = useState("");
  const [p, setP] = useState<Parsed | null>(null);
  const [mapping, setMapping] = useState<string[]>([]);
  const [owner, setOwner] = useState(owners.includes(defaultOwner) ? defaultOwner : "TBD");
  const [agentMayEmail, setAgentMayEmail] = useState(false);
  const [research, setResearch] = useState(false); // off by default: AI research costs money per lead (Benjy 12/7/26)
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [done, setDone] = useState<Record<string, "ok" | "fail" | "busy">>({});
  const [why, setWhy] = useState<string | null>(null);

  const parsed = (d: any) => { setP(d); setMapping(d.mapping); };
  const upload = async (f: File) => {
    setBusy(true); setErr(null);
    try {
      const fd = new FormData(); fd.append("file", f);
      const r = await fetch("/api/leads/import", { method: "POST", body: fd });
      const d = await r.json();
      if (!r.ok) setErr(d.error || "Could not read that file"); else parsed(d);
    } catch { setErr("Could not reach the server"); }
    setBusy(false);
  };
  const fromLink = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/leads/import?step=parse", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sheetUrl }) });
      const d = await r.json();
      if (!r.ok) setErr(d.error || "Could not open that sheet"); else parsed(d);
    } catch { setErr("Could not reach the server"); }
    setBusy(false);
  };
  const runResearch = async (ids: string[]) => {
    let i = 0;
    const worker = async () => {
      while (i < ids.length) {
        const id = ids[i++];
        setDone((d) => ({ ...d, [id]: "busy" }));
        try { const r = await fetch("/api/leads/research", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }); if (!r.ok) { const x = await r.json().catch(() => ({})); if (x.error) setWhy(x.error); } setDone((d) => ({ ...d, [id]: r.ok ? "ok" : "fail" })); }
        catch { setDone((d) => ({ ...d, [id]: "fail" })); }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  };
  const create = async () => {
    if (!p) return;
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/leads/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ headers: p.headers, rows: p.rows, mapping, ownerName: owner, agentMayEmail, research }) });
      const d = await r.json();
      if (!r.ok) { setErr(d.error || "Could not import"); setBusy(false); return; }
      setRes(d); setBusy(false);
      if (research && d.created.length) await runResearch(d.created.map((c: any) => c.id));
    } catch { setErr("Could not reach the server"); setBusy(false); }
  };

  const hasCompany = mapping.includes("companyName");
  const researched = Object.values(done).filter((v) => v === "ok" || v === "fail").length;
  const researching = res && research && res.created.length > 0 && researched < res.created.length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
      <div role="dialog" aria-modal="true" aria-label="Import leads" className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-xl bg-white p-5 shadow-xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Import leads</h2>
          <button aria-label="Close" onClick={() => { if (res) onDone(); onClose(); }} disabled={!!researching}><X className="h-5 w-5 text-gray-400" /></button>
        </div>

        {!p && (
          <div className="space-y-4">
            <p className="text-sm text-gray-600">Bring in your own list from Excel, a CSV, or a Google Sheet. The first row must be the column names. Phone numbers are not imported: you add the right number when you work the lead. Each company is then looked up on the web to fill its Company profile.</p>
            <div className="rounded-lg border-2 border-dashed border-gray-300 p-6 text-center">
              <input ref={fileRef} type="file" accept=".xlsx,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
              <Button onClick={() => fileRef.current?.click()} disabled={busy} className="gap-2">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}Choose an Excel or CSV file</Button>
            </div>
            <div>
              <label className="text-sm text-gray-600" htmlFor="sheet-url">Or paste a Google Sheet link (shared as &quot;Anyone with the link&quot;)</label>
              <div className="mt-1 flex gap-2">
                <Input id="sheet-url" value={sheetUrl} onChange={(e) => setSheetUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/..." />
                <Button variant="outline" onClick={fromLink} disabled={busy || !sheetUrl.trim()}>Open</Button>
              </div>
            </div>
          </div>
        )}

        {p && !res && (
          <div className="space-y-4">
            <p className="text-sm text-gray-600"><b>{p.rows.length}</b> rows found{p.truncated ? " (only the first 1,000 come in; split the sheet for the rest)" : ""}. Check what each column is. Anything set to &quot;Skip&quot; is left out.{p.phoneColumns.length ? ` Phone columns (${p.phoneColumns.join(", ")}) are skipped.` : ""}</p>
            <div className="overflow-x-auto rounded-md border border-gray-200">
              <table className="min-w-full text-xs">
                <thead className="bg-gray-50">
                  <tr>{p.headers.map((h, i) => (
                    <th key={i} className="min-w-[150px] border-b border-gray-200 p-2 text-left align-top font-medium text-gray-700">
                      <div className="mb-1 truncate" title={h}>{h}</div>
                      <select aria-label={`What is the ${h} column`} value={mapping[i] || ""} onChange={(e) => setMapping(mapping.map((m, j) => (j === i ? e.target.value : m)))} className="w-full rounded border border-gray-300 px-1 py-1 text-xs font-normal">
                        {p.fields.map(([k, l]) => <option key={k} value={k} disabled={/phone|mobile|cell|\btel\b|fax/i.test(h) && k !== ""}>{l}</option>)}
                      </select>
                    </th>))}
                  </tr>
                </thead>
                <tbody>
                  {p.rows.slice(0, 5).map((r, i) => <tr key={i} className="border-b border-gray-100">{r.map((c, j) => <td key={j} className={`max-w-[220px] truncate p-2 ${mapping[j] ? "text-gray-800" : "text-gray-300"}`} title={c}>{c}</td>)}</tr>)}
                </tbody>
              </table>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm"><span className="text-gray-600">Owner for rows with no Owner column</span>
                <select value={owner} onChange={(e) => setOwner(e.target.value)} className="mt-1 w-full rounded-md border border-gray-300 px-2 py-2 text-sm">{owners.map((o) => <option key={o} value={o}>{o}</option>)}</select></label>
              <div className="space-y-2 pt-5 text-sm">
                <label className="flex items-start gap-2"><input type="checkbox" checked={research} onChange={(e) => setResearch(e.target.checked)} className="mt-0.5" /><span>Also research each company with AI (fit, what to pitch, where they make it, HQ, related companies). Costs a few cents per company; you can run it later on any single lead with Research company.</span></label>
                <label className="flex items-start gap-2"><input type="checkbox" checked={agentMayEmail} onChange={(e) => setAgentMayEmail(e.target.checked)} className="mt-0.5" /><span>Let Jessica (the outreach agent) email these contacts. Off: the leads are marked &quot;Don&apos;t email (agent)&quot;.</span></label>
              </div>
            </div>
            {!hasCompany && <p className="text-sm text-amber-700">Set one column to Company.</p>}
            {err && <p className="text-sm text-red-600">{err}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => { setP(null); setErr(null); }}>Back</Button>
              <Button onClick={create} disabled={busy || !hasCompany}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : `Import ${p.rows.length} rows`}</Button>
            </div>
          </div>
        )}

        {res && (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm text-gray-800"><CheckCircle2 className="h-4 w-4 text-green-600" /><b>{res.created.length}</b> lead{res.created.length === 1 ? "" : "s"} added as New Lead (Not contacted){res.skipped.length ? `, ${res.skipped.length} skipped` : ""}.</p>
            {research && res.created.length > 0 && (
              <div className="text-sm text-gray-700">
                {researching ? <span className="inline-flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />Researching companies: {researched} of {res.created.length} done. Keep this window open.</span>
                  : <span>Research finished{Object.values(done).some((v) => v === "fail") ? `; ${Object.values(done).filter((v) => v === "fail").length} did not finish${why ? ` (${why})` : ""}. Use Research company on the lead to try again` : ""}.</span>}
              </div>
            )}
            {res.skipped.length > 0 && (
              <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <div className="mb-1 flex items-center gap-1 font-medium"><AlertTriangle className="h-3.5 w-3.5" />Skipped</div>
                <ul className="max-h-40 space-y-0.5 overflow-y-auto">{res.skipped.map((s, i) => <li key={i}>{s.companyName}: {s.reason}</li>)}</ul>
              </div>
            )}
            {err && <p className="text-sm text-red-600">{err}</p>}
            <div className="flex justify-end"><Button onClick={() => { onDone(); onClose(); }} disabled={!!researching}>Done</Button></div>
          </div>
        )}
      </div>
    </div>
  );
}

const FIT: Record<string, [string, string]> = { good: ["Good fit", "bg-green-100 text-green-800"], maybe: ["Maybe a fit", "bg-amber-100 text-amber-800"], poor: ["Poor fit", "bg-gray-200 text-gray-700"] };
export const fitBadge = (fit: string | null | undefined) => (fit && FIT[fit] ? FIT[fit] : null);

// Company profile on the lead (Simon 12/7/26): what the web research found.
export function CompanyProfile({ leadId, onFit }: { leadId: string; onFit?: (fit: string | null) => void }) {
  const [l, setL] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { fetch(`/api/leads/research?id=${leadId}`).then((r) => r.json()).then((d) => d.lead && setL(d.lead)).catch(() => {}); }, [leadId]);
  const run = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/leads/research", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: leadId }) });
      const d = await r.json();
      if (!r.ok) setErr(d.error || "Research failed"); else { setL(d.lead); onFit?.(d.lead.profileFit); }
    } catch { setErr("Could not reach the server"); }
    setBusy(false);
  };
  let sources: { title: string; url: string }[] = [];
  try { sources = l?.profileSources ? JSON.parse(l.profileSources) : []; } catch { /* none */ }
  const fb = fitBadge(l?.profileFit);
  const has = l?.profileStatus === "done";
  const row = (label: string, v: string | null) => v ? <div><div className="text-[11px] font-medium uppercase tracking-wide text-gray-500">{label}</div><div className="text-sm text-gray-800">{v}</div></div> : null;
  return (
    <div className="sm:col-span-3 rounded-md border border-gray-200 bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-gray-500">Company profile{has && l.profileAt && <span className="ml-2 font-normal text-gray-400">researched {new Date(l.profileAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>}</span>
        <button type="button" onClick={run} disabled={busy} className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}{busy ? "Researching (about a minute)…" : has ? "Research again" : "Research company"}
        </button>
      </div>
      {err && <div className="mt-1 text-xs text-red-600">{err}</div>}
      {has ? (
        <div className="mt-2 space-y-2">
          {fb && <div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${fb[1]}`}>{fb[0]}</span>{l.profileFitWhy && <span className="text-sm text-gray-700">{l.profileFitWhy}</span>}</div>}
          {row("Summary", l.profileSummary)}
          {row("What to pitch", l.profilePitch)}
          <div className="grid gap-2 sm:grid-cols-3">{row("Where they make it", l.profileManufacturing)}{row("Headquarters", l.profileHq)}{row("Related companies", l.profileAffiliates)}</div>
          {sources.length > 0 && <div className="text-xs text-gray-500">Sources: {sources.map((s, i) => <a key={i} href={s.url} target="_blank" rel="noreferrer" className="mr-2 text-brand-700 hover:underline">{s.title.length > 40 ? `${s.title.slice(0, 40)}…` : s.title}</a>)}</div>}
        </div>
      ) : (
        <p className="mt-1 text-xs text-gray-400">{l?.profileStatus === "queued" ? "Research is running or was interrupted. Click Research company to run it." : l?.profileStatus === "failed" ? "The last research came back empty. Try again." : "Looks the company up on the web: is it a packaging fit for C&D, what to pitch, where they make it, where HQ is, and related companies."}</p>
      )}
    </div>
  );
}
