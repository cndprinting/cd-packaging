"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CdiData } from "@/app/(internal)/dashboard/cd-industries/page";
import { CDI_COMMISSION_PCT, CDI_MARKUP, CDI_MIN_SALE, CDI_STATUS, IS_ESTIMATE, RUN_LABEL, flTax, money, priceLine, r2, runsOf, sellPrice, tiersOf, totals, unitMoney, type CdiLine, type Run } from "@/lib/cdi";

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function cdiPost(body: any): Promise<{ ok: boolean; error?: string; [k: string]: any }> {
  try {
    const r = await fetch("/api/cdi", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const x = await r.json().catch(() => ({}));
    return r.ok ? { ...x, ok: true } : { ok: false, error: x.error || "Could not save" };
  } catch { return { ok: false, error: "Could not save. Check the connection and try again." }; }
}
export const shortDay = (v: string | null) => (v ? new Date(v).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" }) : "");
const field = "mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500";
const label = "block text-sm font-medium text-gray-800";

export function Estimates({ d, reload, onOrder }: { d: CdiData; reload: () => Promise<void>; onOrder: () => void }) {
  const [edit, setEdit] = useState<any | null>(null);
  const [send, setSend] = useState<any | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [showLost, setShowLost] = useState(false);
  const all = d.orders.filter((o) => IS_ESTIMATE.includes(o.status)), list = all.filter((o) => showLost || o.status !== "lost");
  const lostCount = all.filter((o) => o.status === "lost").length;

  const act = async (body: any, done: string, after?: () => void) => {
    setBusy(true); setMsg(null);
    const r = await cdiPost(body);
    if (!r.ok) setMsg({ ok: false, t: r.error! }); else { setMsg({ ok: true, t: r.invoiceNumber ? `${done} Draft invoice ${r.invoiceNumber} is in Denise's list.` : done }); after?.(); }
    await reload(); setBusy(false);
    return r.ok;
  };
  if (edit) return <Editor d={d} order={edit.id ? edit : null} onClose={async (saved) => { setEdit(null); if (saved) { setMsg({ ok: true, t: "Saved." }); await reload(); } }} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => { setMsg(null); setEdit({}); }} className="gap-2"><Plus className="h-4 w-4" />New estimate</Button>
        {lostCount > 0 && <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={showLost} onChange={(e) => setShowLost(e.target.checked)} />Show lost ({lostCount})</label>}
      </div>
      {msg && <div role="status" className={`rounded-md px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{msg.t}</div>}
      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs text-gray-600"><tr><th className="px-4 py-2.5 font-medium">Estimate</th><th className="px-3 py-2.5 font-medium">Customer</th><th className="px-3 py-2.5 font-medium">Items</th><th className="px-3 py-2.5 text-right font-medium">Sale</th><th className="px-3 py-2.5 font-medium">Salesperson</th><th className="px-3 py-2.5 font-medium">Status</th><th className="px-4 py-2.5"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {list.map((o) => {
              const expired = o.status !== "lost" && o.expiresAt && new Date(o.expiresAt) < new Date();
              return (
                <tr key={o.id} className="border-t border-gray-100">
                  <td className="px-4 py-3 font-medium text-gray-900">{o.number}</td><td className="px-3 py-3">{o.customerName}</td>
                  <td className="max-w-[260px] truncate px-3 py-3 text-gray-600" title={o.lines.map((l: CdiLine) => `${l.qty.toLocaleString()} ${l.name} ${l.spec}`).join("\n")}>{o.lines.map((l: CdiLine) => `${l.name} ${l.spec}`).join(", ")}</td>
                  <td className="px-3 py-3 text-right font-medium tabular-nums">{money(o.subtotal)}</td><td className="px-3 py-3">{o.repName || "House"}</td>
                  <td className="whitespace-nowrap px-3 py-3">{expired ? <span className="text-amber-800">Expired</span> : <>{CDI_STATUS[o.status]}{o.status === "sent" ? ` ${shortDay(o.sentAt)}` : ""}</>}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {o.status === "lost" ? <Button size="sm" variant="outline" disabled={busy} onClick={() => act({ action: "reopen", id: o.id }, `${o.number} reopened.`)}>Reopen</Button> : <div className="flex justify-end gap-2">
                      <Button size="sm" variant="ghost" onClick={() => { setMsg(null); setEdit(o); }}>Edit</Button>
                      <a href={`/print/cd-industries/${o.id}`} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center rounded-lg px-3 text-xs text-gray-700 hover:bg-gray-100">Print</a>
                      <Button size="sm" variant="outline" onClick={() => { setMsg(null); setSend({ o, to: o.contactEmail || "", message: `Hi${o.contactName ? ` ${o.contactName.split(" ")[0]}` : ""},\n\nHere's your estimate. Let me know if you have any questions.` }); }}>{o.status === "sent" ? "Send again" : "Email it"}</Button>
                      <Button size="sm" disabled={busy} onClick={() => { if (window.confirm(`${o.customerName} said yes to ${o.number}?\n\nThis puts a draft invoice for ${money(o.subtotal + o.delivery)} plus tax in Denise's list.`)) act({ action: "won", id: o.id }, `${o.number} is now an order.`, onOrder); }}>Customer said yes</Button>
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => act({ action: "lost", id: o.id }, `${o.number} marked lost.`)}>Lost</Button>
                    </div>}
                  </td>
                </tr>
              );
            })}
            {!list.length && <tr><td colSpan={7} className="px-4 py-12 text-center text-gray-600">No estimates yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {send && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Email estimate" onKeyDown={(e) => { if (e.key === "Escape") setSend(null); }}>
          <div className="w-full max-w-lg space-y-4 rounded-xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-gray-900">Email {send.o.number}</h2>
            <label className={label}>To<input autoFocus type="email" className={field} value={send.to} onChange={(e) => setSend({ ...send, to: e.target.value })} /></label>
            <label className={label}>Message<textarea rows={6} className={field} value={send.message} onChange={(e) => setSend({ ...send, message: e.target.value })} /></label>
            <p className="text-sm text-gray-600">Goes from {d.me.email}, with the estimate below your message.</p>
            {msg && !msg.ok && <div role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{msg.t}</div>}
            <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setSend(null)}>Cancel</Button><Button disabled={busy || !send.to.trim()} onClick={async () => { if (await act({ action: "send", id: send.o.id, to: send.to, message: send.message }, `${send.o.number} sent to ${send.to}.`)) setSend(null); }}>{busy ? "Sending..." : "Send"}</Button></div>
          </div>
        </div>
      )}
    </div>
  );
}

type L = { key: number; sku: string; run: Run; qty: string };
let nextKey = 1;

function Editor({ d, order, onClose }: { d: CdiData; order: any | null; onClose: (saved: boolean) => void }) {
  const meRep = d.owner ? "" : d.me.id; // owners' own sales default to House
  const [co, setCo] = useState<{ id: string; name: string } | null>(order ? { id: order.companyId, name: order.customerName } : null);
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<any[] | null>(null);
  const [f, setF] = useState({
    contactName: order?.contactName || "", contactEmail: order?.contactEmail || "", shipTo: order?.shipTo || "", shipVia: order?.shipVia || "cd", poNumber: order?.poNumber || "", note: order?.note || "",
    delivery: order?.delivery ? String(order.delivery) : "", taxExempt: !!order?.taxExempt, repId: order ? order.repId || "" : meRep, markupPct: String(order?.markupPct ?? CDI_MARKUP), payTerms: order?.payTerms || "full",
  });
  const [lines, setLines] = useState<L[]>(order ? order.lines.map((l: CdiLine) => ({ key: nextKey++, sku: l.sku, run: l.run, qty: String(l.qty) })) : [{ key: nextKey++, sku: "", run: "printed", qty: "" }]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const up = (ch: Partial<typeof f>) => setF((x) => ({ ...x, ...ch }));
  const upLine = (key: number, ch: Partial<L>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...ch } : l)));

  useEffect(() => {
    const q = search.trim();
    if (q.length < 2) { setFound(null); return; }
    let on = true;
    const t = setTimeout(async () => { try { const r = await fetch(`/api/cdi?customers=${encodeURIComponent(q)}`); const x = await r.json(); if (on) setFound(x.customers || []); } catch { if (on) setFound([]); } }, 250);
    return () => { on = false; clearTimeout(t); };
  }, [search]);
  const pick = (c: any) => {
    const ct = c.contacts?.find((x: any) => x.email) || c.contacts?.[0];
    setCo({ id: c.id, name: c.name }); setSearch(""); setFound(null);
    up({ contactName: ct?.name || "", contactEmail: ct?.email || "", shipTo: [c.name, c.address, [c.city, [c.state, c.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")].filter(Boolean).join("\n") });
  };

  const ready = useMemo(() => d.items.filter((i) => i.ready && runsOf(i.prices).length), [d.items]);
  const groups = useMemo(() => [...new Set(ready.map((i) => i.line))], [ready]);
  const pct = Number(f.markupPct) || 0;
  const priced = lines.map((l) => {
    const it = d.items.find((i) => i.sku === l.sku);
    if (!it) return null;
    if (!it.ready) return { error: `${it.sku} isn't ready to quote` };
    return Number(l.qty.replace(/\D/g, "")) ? priceLine(it, l.run, Number(l.qty.replace(/\D/g, "")), pct) : null;
  });
  const good = priced.filter((p): p is CdiLine => !!p && !("error" in p));
  const t = totals(good), delivery = Math.max(0, Number(f.delivery.replace(/[$,\s]/g, "")) || 0), tax = flTax(t.subtotal, f.taxExempt), commission = f.repId ? r2(t.subtotal * CDI_COMMISSION_PCT / 100) : 0;
  const under = t.subtotal > 0 && t.subtotal < CDI_MIN_SALE;

  const save = async () => {
    if (!co) { setErr("Pick the customer"); return; }
    const used = lines.filter((l) => l.sku || l.qty);
    setBusy(true); setErr("");
    const r = await cdiPost({ action: "save", id: order?.id, companyId: co.id, ...f, markupPct: Number(f.markupPct), lines: used.map((l) => ({ sku: l.sku, run: l.run, qty: Number(l.qty.replace(/\D/g, "")) })) });
    setBusy(false);
    if (r.ok) onClose(true); else setErr(r.error!);
  };
  const row = (k: string, v: string, strong = false) => <div className={`flex justify-between gap-4 ${strong ? "border-t border-gray-200 pt-2 text-base font-semibold text-gray-900" : "text-gray-700"}`}><span>{k}</span><span className="tabular-nums">{v}</span></div>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><h2 className="text-lg font-semibold text-gray-900">{order ? `Estimate ${order.number}` : "New estimate"}</h2><Button variant="ghost" onClick={() => onClose(false)}>Back to estimates</Button></div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-5">
          <section className="rounded-lg border border-gray-200 bg-white p-5">
            <h3 className="mb-3 font-semibold text-gray-900">Customer</h3>
            {co ? <div className="flex items-center gap-3 text-sm"><span className="text-base font-medium text-gray-900">{co.name}</span><button type="button" onClick={() => setCo(null)} className="text-brand-700 underline">Change</button></div> : (
              <div className="relative">
                <Input autoFocus aria-label="Find a customer" placeholder="Type the customer's name" value={search} onChange={(e) => setSearch(e.target.value)} />
                {found && <div className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg">{found.map((c) => <button key={c.id} type="button" onClick={() => pick(c)} className="block w-full px-3 py-2 text-left text-sm hover:bg-gray-50"><span className="font-medium text-gray-900">{c.name}</span>{c.city && <span className="ml-2 text-gray-600">{c.city}, {c.state}</span>}</button>)}{!found.length && <p className="px-3 py-3 text-sm text-gray-600">No customer by that name. Add them in Customers first.</p>}</div>}
              </div>
            )}
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <label className={label}>Contact<input className={field} value={f.contactName} onChange={(e) => up({ contactName: e.target.value })} /></label>
              <label className={label}>Email<input type="email" className={field} value={f.contactEmail} onChange={(e) => up({ contactEmail: e.target.value })} /></label>
              <label className={label}>Customer PO #<input className={field} value={f.poNumber} onChange={(e) => up({ poNumber: e.target.value })} /></label>
            </div>
          </section>

          <section className="rounded-lg border border-gray-200 bg-white p-5">
            <h3 className="mb-3 font-semibold text-gray-900">Items</h3>
            {!ready.length && <p className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">No items are ready to quote yet. Benjy or Nitay marks them ready on the Price list tab.</p>}
            <div className="space-y-3">
              {lines.map((l, i) => {
                const it = d.items.find((x) => x.sku === l.sku), runs = it ? runsOf(it.prices) : [], tiers = it ? tiersOf(it.prices, l.run) : [], p = priced[i];
                return (
                  <div key={l.key} className="border-b border-gray-100 pb-3 last:border-0">
                    <div className="grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_110px_130px_100px_32px]">
                      <select aria-label={`Item ${i + 1}`} className={field.replace("mt-1 ", "")} value={l.sku} onChange={(e) => { const n = d.items.find((x) => x.sku === e.target.value); const rs = n ? runsOf(n.prices) : []; upLine(l.key, { sku: e.target.value, run: rs.includes(l.run) ? l.run : rs[0] || "printed" }); }}>
                        <option value="">Pick an item</option>
                        {it && !it.ready && <option value={it.sku}>{it.name} {it.spec} (not ready)</option>}
                        {groups.map((g) => <optgroup key={g} label={g}>{ready.filter((x) => x.line === g).map((x) => <option key={x.sku} value={x.sku}>{x.name}, {x.spec} ({x.sku})</option>)}</optgroup>)}
                      </select>
                      <select aria-label={`Print for item ${i + 1}`} disabled={!it} className={field.replace("mt-1 ", "")} value={l.run} onChange={(e) => upLine(l.key, { run: e.target.value as Run })}>{(runs.length ? runs : (["printed"] as Run[])).map((x) => <option key={x} value={x}>{RUN_LABEL[x]}</option>)}</select>
                      <input aria-label={`Quantity for item ${i + 1}`} inputMode="numeric" placeholder="Quantity" className={`${field.replace("mt-1 ", "")} text-right`} value={l.qty ? Number(l.qty.replace(/\D/g, "") || 0).toLocaleString("en-US") : ""} onChange={(e) => upLine(l.key, { qty: e.target.value.replace(/\D/g, "").slice(0, 9) })} />
                      <span className="text-right text-sm font-medium tabular-nums text-gray-900">{p && !("error" in p) ? money(p.amount) : ""}</span>
                      <button type="button" aria-label={`Remove item ${i + 1}`} onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [{ key: nextKey++, sku: "", run: "printed", qty: "" }]))} className="rounded p-1.5 text-gray-500 hover:bg-gray-100 hover:text-red-700"><Trash2 className="h-4 w-4" /></button>
                    </div>
                    {it && tiers.length > 0 && <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-gray-600">{tiers.map((x) => <button key={x.qty} type="button" onClick={() => upLine(l.key, { qty: String(x.qty) })} className={`rounded-full border px-2 py-0.5 ${Number(l.qty) === x.qty ? "border-brand-600 bg-brand-50 text-brand-700" : "border-gray-300 hover:bg-gray-50"}`}>{x.qty.toLocaleString("en-US")} at {unitMoney(sellPrice(x.cost, pct))}</button>)}</div>}
                    {p && "error" in p && <p className="mt-1 text-xs text-red-700">{p.error}</p>}
                  </div>
                );
              })}
            </div>
            <Button variant="outline" size="sm" className="mt-3 gap-1.5" onClick={() => setLines((ls) => [...ls, { key: nextKey++, sku: "", run: "printed", qty: "" }])}><Plus className="h-4 w-4" />Add an item</Button>
          </section>

          <section className="rounded-lg border border-gray-200 bg-white p-5">
            <h3 className="mb-3 font-semibold text-gray-900">Delivery</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <fieldset className="space-y-2 text-sm text-gray-800"><legend className="mb-1 font-medium">How it gets there</legend>
                {([["cd", "Through C&D (goes on Shayla's list)"], ["direct", "Straight to the customer"]] as const).map(([k, t2]) => <label key={k} className="flex items-center gap-2"><input type="radio" name="shipVia" checked={f.shipVia === k} onChange={() => up({ shipVia: k })} />{t2}</label>)}
                <label className={`${label} pt-2`}>Delivery charge<input inputMode="decimal" placeholder="$0.00" className={field} value={f.delivery} onChange={(e) => up({ delivery: e.target.value })} /></label>
              </fieldset>
              <label className={label}>Ship to<textarea rows={5} className={field} value={f.shipTo} onChange={(e) => up({ shipTo: e.target.value })} /></label>
            </div>
            <label className={`${label} mt-4`}>Note to the customer (shows on the estimate)<textarea rows={2} className={field} value={f.note} onChange={(e) => up({ note: e.target.value })} /></label>
          </section>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-0 lg:self-start">
          <div className="space-y-2 rounded-lg border border-gray-200 bg-white p-5 text-sm">
            {row("Items", money(t.subtotal))}{delivery > 0 && row("Delivery", money(delivery))}{row(f.taxExempt ? "Sales tax (exempt)" : "Sales tax", money(tax))}{row("Customer pays", money(t.subtotal + delivery + tax), true)}
            <label className="flex items-center gap-2 pt-1 text-gray-700"><input type="checkbox" checked={f.taxExempt} onChange={(e) => up({ taxExempt: e.target.checked })} />Tax exempt (resale certificate)</label>
            {under && <p className="rounded-md bg-amber-50 px-3 py-2 text-amber-900">Under the {money(CDI_MIN_SALE)} minimum sale.{d.owner ? " You can save it anyway." : ""}</p>}
            {err && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-red-700">{err}</p>}
            <Button className="mt-2 w-full" disabled={busy} onClick={save}>{busy ? "Saving..." : "Save estimate"}</Button>
          </div>
          <div className="space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-5 text-sm">
            <h3 className="font-semibold text-gray-900">Internal only</h3>
            {row("Martin's cost", money(t.cost))}{row(`Commission (${CDI_COMMISSION_PCT}%)`, money(commission))}{row("We keep", money(r2(t.subtotal - t.cost - commission)), true)}
            <label className={`${label} pt-2`}>Salesperson<select className={field} value={f.repId} onChange={(e) => up({ repId: e.target.value })}><option value="">House (no commission)</option>{d.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            {d.owner ? <>
              <label className={label}>Markup %<input inputMode="decimal" className={field} value={f.markupPct} onChange={(e) => up({ markupPct: e.target.value.replace(/[^\d.]/g, "") })} /></label>
              <label className={label}>Payment<select className={field} value={f.payTerms} onChange={(e) => up({ payTerms: e.target.value })}><option value="full">100% up front</option><option value="deposit50">50% down</option></select></label>
            </> : <p className="text-gray-600">Markup {pct}%, {f.payTerms === "deposit50" ? "50% down" : "100% up front"}. Benjy or Nitay can change these.</p>}
          </div>
        </aside>
      </div>
    </div>
  );
}
