"use client";

// Credit apps on the Invoices page (Benjy 12/11/26): "Send credit app" to a new customer, see
// who has filled it in, open what came back. Owners and accounting only.
import { useEffect, useState } from "react";
import { Loader2, Send, X, Eye, Printer, FileText } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CreditAppView } from "./credit-app-view";
import { FILE_KINDS, label } from "@/lib/credit-app";

/* eslint-disable @typescript-eslint/no-explicit-any */
const day = (v?: string | null) => (v ? new Date(v).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" }) : "");
const STATUS: Record<string, [string, string]> = {
  sent: ["Waiting on customer", "bg-amber-100 text-amber-800"],
  submitted: ["Filled in", "bg-emerald-100 text-emerald-800"],
  expired: ["Link expired", "bg-gray-100 text-gray-600"],
  cancelled: ["Cancelled", "bg-gray-100 text-gray-400"],
};

export function CreditAppsPanel({ openId, onClose }: { openId?: string | null; onClose: () => void }) {
  const [apps, setApps] = useState<any[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [send, setSend] = useState<{ q: string; companyId: string | null; customerName: string; contactName: string; email: string } | null>(null);
  const [found, setFound] = useState<any[]>([]);
  const [picked, setPicked] = useState("");   // a prospect picked from the list: do not search its name again
  const [noHit, setNoHit] = useState("");     // the last search that found nobody
  const [busy, setBusy] = useState<string | null>(null);
  const [view, setView] = useState<any | null>(null);

  const load = () => fetch("/api/credit-apps").then((r) => r.json()).then((d) => setApps(d.apps || [])).catch(() => setApps([]));
  useEffect(() => { load(); }, []);
  useEffect(() => { if (openId) openApp(openId); }, [openId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const q = send?.q.trim() || "";
    if (!send || q.length < 2 || send.companyId || q === picked) { setFound([]); setNoHit(""); return; }
    let on = true;
    const t = setTimeout(async () => { try { const r = await fetch(`/api/credit-apps?customers=${encodeURIComponent(q)}`); const x = await r.json(); if (on) { setFound(x.customers || []); setNoHit(r.ok && !(x.customers || []).length ? q : ""); if (!r.ok) setMsg(x.error || "The customer search failed. Try again."); } } catch { if (on) { setFound([]); setMsg("The customer search failed. Try again."); } } }, 250);
    return () => { on = false; clearTimeout(t); };
  }, [send?.q, send?.companyId]); // eslint-disable-line react-hooks/exhaustive-deps

  const openApp = async (id: string, reveal = false) => {
    setBusy("view" + id);
    try { const r = await fetch(`/api/credit-apps?id=${id}${reveal ? "&reveal=1" : ""}`); const d = await r.json(); if (!r.ok) setMsg(d.error || "Could not open it"); else setView({ ...d.app, revealed: reveal }); }
    finally { setBusy(null); }
  };
  const post = async (body: any, ok: string) => {
    setBusy(body.action + (body.id || "")); setMsg(null);
    try {
      const r = await fetch("/api/credit-apps", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json();
      if (!r.ok) { setMsg(d.error || "Failed"); return false; }
      setMsg(ok.replace("{to}", d.to || "")); await load(); return true;
    } catch { setMsg("Failed"); return false; } finally { setBusy(null); }
  };
  const doSend = async () => {
    if (!send) return;
    const name = send.customerName || send.q;
    if (await post({ action: "send", companyId: send.companyId, customerName: name, contactName: send.contactName, email: send.email }, `Credit app sent to {to}`)) setSend(null);
  };

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Credit applications</h2>
          <p className="text-sm text-gray-500">The customer gets a link, fills in and signs our credit app online, and it comes back here. Denise gets an email when it does.</p>
        </div>
        <div className="flex gap-2">
          {!send && <Button onClick={() => setSend({ q: "", companyId: null, customerName: "", contactName: "", email: "" })}><Send className="mr-1 h-4 w-4" />Send credit app</Button>}
          <Button variant="outline" onClick={onClose}>Close</Button>
        </div>
      </div>

      {send && (
        <div className="mt-4 rounded-md border border-gray-200 bg-gray-50 p-4">
          <div className="grid gap-3 md:grid-cols-3">
            <div className="relative">
              <label className="mb-1 block text-xs font-medium text-gray-700" htmlFor="ca-cust">Customer</label>
              <Input id="ca-cust" value={send.companyId ? send.customerName : send.q} onChange={(e) => setSend({ ...send, q: e.target.value, customerName: e.target.value, companyId: null })} placeholder="Type to search, or a new name" autoComplete="off" />
              {send.companyId && <div className="mt-1 text-[11px] text-emerald-700">Linked to the customer record <button type="button" className="ml-1 underline" onClick={() => setSend({ ...send, companyId: null })}>change</button></div>}
              {!send.companyId && noHit && noHit === send.q.trim() && <div className="mt-1 text-[11px] text-gray-500">Not in Customers or Leads. It will go out under the name you typed.</div>}
              {found.length > 0 && !send.companyId && (
                <div className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-gray-200 bg-white shadow-lg">
                  {found.map((c) => (
                    <button key={c.id} type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-gray-50" onClick={() => { setPicked(c.lead ? c.name : ""); setSend({ ...send, companyId: c.lead ? null : c.id, customerName: c.name, q: c.name, contactName: send.contactName || c.contactName || "", email: send.email || c.contactEmail || "" }); setFound([]); }}>
                      <div className="text-gray-900">{c.name}{c.lead && <span className="ml-2 rounded bg-violet-100 px-1.5 text-[11px] text-violet-800">prospect</span>}</div><div className="text-[11px] text-gray-500">{[c.city, c.state].filter(Boolean).join(", ")}{c.contactEmail ? ` · ${c.contactEmail}` : ""}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div><label className="mb-1 block text-xs font-medium text-gray-700" htmlFor="ca-name">Contact name</label><Input id="ca-name" value={send.contactName} onChange={(e) => setSend({ ...send, contactName: e.target.value })} /></div>
            <div><label className="mb-1 block text-xs font-medium text-gray-700" htmlFor="ca-email">Their email</label><Input id="ca-email" type="email" value={send.email} onChange={(e) => setSend({ ...send, email: e.target.value })} /></div>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <Button onClick={doSend} disabled={!!busy || !(send.customerName || send.q).trim() || !send.email.trim()}>{busy === "send" ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Send className="mr-1 h-4 w-4" />}Send it</Button>
            <Button variant="outline" onClick={() => setSend(null)}>Cancel</Button>
            <span className="text-xs text-gray-500">Goes out from your mailbox. The link is good for 30 days.</span>
          </div>
        </div>
      )}

      {msg && <div className="mt-3 text-sm text-gray-700">{msg}</div>}

      <div className="mt-4 overflow-x-auto">
        {apps === null ? <Loader2 className="mx-auto h-5 w-5 animate-spin text-gray-400" /> : apps.length === 0 ? <p className="py-6 text-center text-sm text-gray-500">No credit apps sent yet.</p> : (
          <table className="w-full text-sm">
            <thead><tr className="border-b text-left text-xs text-gray-500"><th className="py-2 pr-3">Customer</th><th className="py-2 pr-3">Sent to</th><th className="py-2 pr-3">Sent</th><th className="py-2 pr-3">Status</th><th className="py-2 text-right">Actions</th></tr></thead>
            <tbody>
              {apps.map((a) => {
                const [l, cls] = STATUS[a.status] || [a.status, "bg-gray-100 text-gray-600"];
                return (
                  <tr key={a.id} className="border-b border-gray-100">
                    <td className="py-2 pr-3">{a.companyId ? <a className="text-gray-900 hover:text-brand-600 hover:underline" href={`/dashboard/customers/${a.companyId}`}>{a.customerName}</a> : a.customerName}</td>
                    <td className="py-2 pr-3 text-gray-600">{a.contactName ? `${a.contactName} · ` : ""}{a.sentTo}</td>
                    <td className="py-2 pr-3 text-gray-600">{day(a.createdAt)}{a.sentBy ? ` · ${a.sentBy}` : ""}</td>
                    <td className="py-2 pr-3"><span className={`rounded px-2 py-0.5 text-xs font-medium ${cls}`}>{l}</span><div className="text-[11px] text-gray-400">{a.status === "submitted" ? `${day(a.submittedAt)} by ${a.signedName}` : a.status === "sent" ? (a.openedAt ? `Opened ${day(a.openedAt)}` : "Not opened yet") : ""}</div></td>
                    <td className="py-2 text-right">
                      <div className="flex justify-end gap-1">
                        {a.status === "submitted" && <Button size="sm" onClick={() => openApp(a.id)} disabled={!!busy}><FileText className="mr-1 h-3.5 w-3.5" />Open</Button>}
                        {(a.status === "sent" || a.status === "expired") && <Button size="sm" variant="outline" onClick={() => post({ action: "resend", id: a.id }, "Sent again to {to}")} disabled={!!busy}>Send again</Button>}
                        {a.status === "sent" && <Button size="sm" variant="outline" onClick={() => { if (confirm(`Cancel the credit app for ${a.customerName}? The link stops working.`)) post({ action: "cancel", id: a.id }, "Cancelled"); }} disabled={!!busy}>Cancel</Button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {view && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" role="dialog" aria-modal="true" aria-label={`Credit application for ${view.customerName}`}>
          <div className="my-6 w-full max-w-3xl rounded-lg bg-white p-6 shadow-xl">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-xl font-bold text-gray-900">{view.customerName}</h2>
                <p className="text-sm text-gray-500">Credit application · filled in {day(view.submittedAt)} by {view.signedName} · sent by {view.sentBy}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {view.hasSecret && !view.revealed && <Button size="sm" variant="outline" onClick={() => openApp(view.id, true)} disabled={!!busy}><Eye className="mr-1 h-3.5 w-3.5" />Show full numbers</Button>}
                <a href={`/print/credit-app/${view.id}${view.revealed ? "?reveal=1" : ""}`} target="_blank" rel="noreferrer" className="inline-flex items-center rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"><Printer className="mr-1 h-3.5 w-3.5" />Print / PDF</a>
                <button type="button" onClick={() => setView(null)} className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100" aria-label="Close"><X className="h-5 w-5" /></button>
              </div>
            </div>
            {view.revealed && <div className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">Full Social Security and account numbers are showing. This was logged.</div>}
            {view.files?.length > 0 && <div className="mb-4 flex flex-wrap gap-2">{view.files.map((f: any) => <a key={f.id} href={`/api/credit-apps/file?id=${f.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs text-gray-700 hover:bg-gray-100"><FileText className="h-3.5 w-3.5" />{label(FILE_KINDS, f.kind)}: {f.name}</a>)}</div>}
            <CreditAppView app={view} />
            {view.log && <details className="mt-5 text-xs text-gray-500"><summary className="cursor-pointer">History</summary><pre className="mt-1 whitespace-pre-wrap font-sans">{view.log}</pre></details>}
          </div>
        </div>
      )}
    </Card>
  );
}
