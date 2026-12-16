"use client";

import { useMemo, useRef, useState } from "react";
import { Search, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CdiData } from "@/app/(internal)/dashboard/cd-industries/page";
import { CDI_MARKUP, RUN_LABEL, holdFor, holdText, runsOf, sellPrice, tiersOf, unitMoney, type CdiItemT } from "@/lib/cdi";

export function PriceList({ d, reload }: { d: CdiData; reload: () => Promise<void> }) {
  const sectors = useMemo(() => [...new Set(d.items.map((i) => i.sector))], [d.items]);
  const [sector, setSector] = useState(sectors[0] || "");
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ file: File; r: any } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const qtys = useMemo(() => [...new Set(d.items.flatMap((i) => runsOf(i.prices).flatMap((r) => tiersOf(i.prices, r).map((t) => t.qty))))].sort((a, b) => a - b), [d.items]);
  const shown = d.items.filter((i) => (q.trim() ? [i.sku, i.name, i.spec, i.line].some((v) => v.toLowerCase().includes(q.trim().toLowerCase())) : i.sector === (sector || sectors[0])));
  const lines = [...new Set(shown.map((i) => i.line))];

  const markReady = async (items: CdiItemT[], ready: boolean) => {
    const flagged = items.filter((i) => i.issue);
    if (ready && flagged.length && !window.confirm(`${flagged.length === 1 ? `${flagged[0].sku} has something to check` : `${flagged.length} of these have something to check`}:\n\n${flagged.slice(0, 6).map((i) => `${i.sku}: ${i.issue}`).join("\n")}\n\nMark ready anyway?`)) return;
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/cdi", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "ready", skus: items.map((i) => i.sku), ready }) });
      if (!r.ok) setMsg({ ok: false, t: (await r.json()).error || "Could not save" });
      await reload();
    } catch { setMsg({ ok: false, t: "Could not save" }); }
    setBusy(false);
  };
  const upload = async (file: File, apply: boolean) => {
    setBusy(true); setMsg(null);
    try {
      const f = new FormData(); f.append("file", file); if (apply) f.append("apply", "1");
      const r = await fetch("/api/cdi/prices", { method: "POST", body: f }); const x = await r.json();
      if (!r.ok) { setMsg({ ok: false, t: x.error || "Could not read that file" }); setPending(null); }
      else if (!apply) setPending({ file, r: x });
      else { setPending(null); setMsg({ ok: true, t: `Prices loaded: ${x.added} new, ${x.changed} changed, ${x.same} the same.` }); await reload(); }
    } catch { setMsg({ ok: false, t: "Could not read that file" }); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {sectors.map((s) => <button key={s} type="button" aria-pressed={!q && s === (sector || sectors[0])} onClick={() => { setSector(s); setQ(""); }} className={`rounded-full border px-3 py-1 text-sm ${!q && s === (sector || sectors[0]) ? "border-brand-600 bg-brand-50 font-medium text-brand-700" : "border-gray-300 text-gray-600 hover:bg-gray-50"}`}>{s}</button>)}
        <div className="relative ml-auto w-64"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" /><Input aria-label="Search items" placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" /></div>
        {d.owner && <><input ref={picker} type="file" accept=".xlsx" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f, false); }} /><Button variant="outline" disabled={busy} onClick={() => picker.current?.click()} className="gap-2"><Upload className="h-4 w-4" />Load Martin&apos;s sheet</Button></>}
      </div>
      <p className="text-sm text-gray-600">{d.owner ? `Bold is our price (${CDI_MARKUP}% markup). Gray is Martin's cost. ` : "Price each, by quantity. "}Only items marked Ready can go on an estimate.</p>
      {msg && <div role="status" className={`rounded-md px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{msg.t}</div>}
      {pending && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-gray-900">
          <p className="font-medium">{pending.file.name}: {pending.r.total} items</p>
          <p className="mt-1">{pending.r.added} new, {pending.r.changed} with changed prices, {pending.r.same} the same{pending.r.missing ? `, ${pending.r.missing} of ours not on this sheet (left alone)` : ""}. New and changed items go to Not ready.</p>
          <div className="mt-3 flex gap-2"><Button size="sm" disabled={busy} onClick={() => upload(pending.file, true)}>Load these prices</Button><Button size="sm" variant="outline" onClick={() => setPending(null)}>Cancel</Button></div>
        </div>
      )}
      {d.items.length === 0 && <div className="rounded-lg border border-dashed border-gray-300 p-10 text-center text-sm text-gray-600">No prices yet.{d.owner ? " Load Martin's sheet to start." : ""}</div>}
      {q && !shown.length && <p className="text-sm text-gray-600">No items match.</p>}
      {lines.map((line) => {
        const items = shown.filter((i) => i.line === line), priced = items.filter((i) => runsOf(i.prices).length), allReady = priced.length > 0 && priced.every((i) => i.ready);
        const notes = [...new Set(items.map((i) => i.note).filter(Boolean))] as string[];
        return (
          <section key={line} className="overflow-hidden rounded-lg border border-gray-200 bg-white">
            <div className="flex flex-wrap items-center gap-3 border-b border-gray-200 bg-gray-50 px-4 py-2.5">
              <h2 className="font-semibold text-gray-900">{line}</h2>
              <span className="text-sm text-gray-600">{priced.filter((i) => i.ready).length} of {items.length} ready</span>
              {d.owner && priced.length > 0 && <Button size="sm" variant="outline" disabled={busy} className="ml-auto" onClick={() => markReady(priced, !allReady)}>{allReady ? "Mark all not ready" : "Mark all ready"}</Button>}
            </div>
            {notes.length > 0 && <p className="border-b border-gray-100 px-4 py-2 text-sm text-gray-700"><span className="font-medium">Martin&apos;s notes:</span> {notes.join(" · ")}</p>}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-xs text-gray-600"><th className="px-4 py-2 text-left font-medium">Item</th><th className="px-2 py-2 text-left font-medium">Print</th>{qtys.map((n) => <th key={n} className="px-2 py-2 text-right font-medium">{n.toLocaleString("en-US")}</th>)}<th className="px-4 py-2 text-left font-medium">Status</th></tr></thead>
                <tbody>{items.map((i) => {
                  const runs = runsOf(i.prices);
                  return (runs.length ? runs : [null]).map((run, k) => (
                    <tr key={i.id + (run || "")} className={k === 0 ? "border-t border-gray-100" : ""}>
                      {k === 0 && <td rowSpan={runs.length || 1} className="px-4 py-2 align-top"><div className="font-medium text-gray-900">{i.name}</div><div className="text-xs text-gray-600">{i.sku} · {i.spec}</div>{holdFor(i.sku) && <div className="mt-1 max-w-[260px] text-xs text-amber-800">{holdText(holdFor(i.sku)!)}</div>}{i.issue && <div className="mt-1 max-w-[260px] text-xs text-amber-800">Check: {i.issue}</div>}</td>}
                      <td className="px-2 py-2 align-top text-gray-600">{run ? RUN_LABEL[run] : ""}</td>
                      {qtys.map((n) => { const t = run ? tiersOf(i.prices, run).find((x) => x.qty === n) : null; return <td key={n} className="whitespace-nowrap px-2 py-2 text-right align-top tabular-nums">{t ? <><div className="font-semibold text-gray-900">{unitMoney(sellPrice(t.cost, d.owner ? CDI_MARKUP : 0))}</div>{d.owner && <div className="text-xs text-gray-500">{unitMoney(t.cost)}</div>}</> : <span className="text-gray-300">-</span>}</td>; })}
                      {k === 0 && <td rowSpan={runs.length || 1} className="whitespace-nowrap px-4 py-2 align-top">
                        {!runs.length ? <span className="text-xs text-gray-500">No price</span> : <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${i.ready ? "bg-emerald-100 text-emerald-800" : "bg-gray-100 text-gray-700"}`}>{i.ready ? "Ready" : "Not ready"}</span>}
                        {d.owner && runs.length > 0 && <button type="button" disabled={busy} onClick={() => markReady([i], !i.ready)} className="ml-2 text-xs text-brand-700 underline">{i.ready ? "Undo" : "Mark ready"}</button>}
                      </td>}
                    </tr>
                  ));
                })}</tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}
