"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CdiData } from "@/app/(internal)/dashboard/cd-industries/page";
import { cdiPost, shortDay } from "@/components/cdi/estimates";
import { IS_ESTIMATE, RUN_LABEL, money, type CdiLine } from "@/lib/cdi";

/* eslint-disable @typescript-eslint/no-explicit-any */
const STEPS = ["won", "ordered", "transit", "shipped"];
const STEP_NAME: Record<string, string> = { won: "Paid", ordered: "Ordered from Martin", transit: "On the water", shipped: "Shipped" };
const utcDay = (v: string | null) => (v ? new Date(v).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "");
const input = "h-9 rounded-lg border border-gray-300 bg-white px-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500";

export function Orders({ d, reload }: { d: CdiData; reload: () => Promise<void> }) {
  const [done, setDone] = useState(false);
  const all = d.orders.filter((o) => !IS_ESTIMATE.includes(o.status)), list = all.filter((o) => (done ? o.status === "shipped" : o.status !== "shipped"));
  return (
    <div className="space-y-4">
      <div className="flex gap-2 text-sm" role="group" aria-label="Show">{([[false, "Open"], [true, "Shipped"]] as const).map(([k, l]) => <button key={l} type="button" aria-pressed={done === k} onClick={() => setDone(k)} className={`rounded-full border px-3 py-1 ${done === k ? "border-brand-600 bg-brand-50 font-medium text-brand-700" : "border-gray-300 text-gray-600 hover:bg-gray-50"}`}>{l} ({all.filter((o) => (k ? o.status === "shipped" : o.status !== "shipped")).length})</button>)}</div>
      {!list.length && <div className="rounded-lg border border-dashed border-gray-300 p-12 text-center text-sm text-gray-600">{done ? "Nothing shipped yet." : "No open orders. An estimate becomes an order when the customer says yes."}</div>}
      {list.map((o) => <OrderCard key={o.id} o={o} reload={reload} />)}
    </div>
  );
}

function OrderCard({ o, reload }: { o: any; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [eta, setEta] = useState(o.eta ? String(o.eta).slice(0, 10) : "");
  const [carrier, setCarrier] = useState(""), [tracking, setTracking] = useState("");
  const act = async (body: any) => { setBusy(true); setErr(""); const r = await cdiPost({ id: o.id, ...body }); if (!r.ok) setErr(r.error!); await reload(); setBusy(false); };
  const at = STEPS.indexOf(o.status); // the step it's on; "won" means waiting on the money
  const inv = o.invoice;
  const shaylas = o.shipVia === "cd" && o.shipment;
  const invText = !inv ? "No invoice" : inv.status === "cancelled" ? "Cancelled" : inv.status === "draft" ? "Denise is reviewing it" : inv.paid >= inv.total - 0.01 ? "Paid" : `${money(inv.total - inv.paid)} still owed`;
  const canUndo = o.status === "won" && (!inv || ["draft", "cancelled"].includes(inv.status));

  return (
    <article className="rounded-lg border border-gray-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="font-semibold text-gray-900">{o.customerName} <span className="font-normal text-gray-600">· {o.number}</span></h2><ul className="mt-1 text-sm text-gray-700">{o.lines.map((l: CdiLine, i: number) => <li key={i}>{l.qty.toLocaleString("en-US")} {l.name}, {l.spec}, {RUN_LABEL[l.run].toLowerCase()}</li>)}</ul></div>
        <div className="text-right text-sm"><div className="text-base font-semibold tabular-nums text-gray-900">{money(o.subtotal)}</div><div className="text-gray-600">{o.repName || "House"}</div>{inv && <div className="text-gray-600"><Link href="/dashboard/invoices" className="text-brand-700 underline">{inv.number}</Link> · {invText}</div>}</div>
      </div>
      <ol className="mt-4 grid grid-cols-4 gap-2">
        {STEPS.map((s, i) => {
          const ok = i === 0 ? o.paid || at > 0 : i <= at;
          const next = !ok && (i === 0 ? at === 0 : i === at + 1 && (i > 1 || o.paid));
          return <li key={s} className={`border-t-4 pt-2 text-sm ${ok ? "border-emerald-500 text-gray-900" : next ? "border-amber-400 font-medium text-gray-900" : "border-gray-200 text-gray-500"}`}><span className="inline-flex items-center gap-1">{ok && <Check className="h-4 w-4 text-emerald-600" aria-label="done" />}{i === 0 && o.payTerms === "deposit50" ? "50% paid" : STEP_NAME[s]}</span><div className="text-xs font-normal text-gray-600">{s === "ordered" && o.orderedAt ? shortDay(o.orderedAt) : s === "transit" && o.eta && at >= 1 ? `Expected ${utcDay(o.eta)}` : s === "shipped" && o.shippedAt ? shortDay(o.shippedAt) : ""}</div></li>;
        })}
      </ol>
      <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
        {o.status === "won" && !o.paid && <span className="inline-flex items-center gap-2 rounded-md bg-amber-50 px-3 py-2 text-amber-900"><Lock className="h-4 w-4" />{inv?.status === "cancelled" ? "The invoice was cancelled." : `Don't order yet. Waiting for ${o.payTerms === "deposit50" ? "the 50% deposit" : "payment in full"}.`}</span>}
        {o.status === "won" && o.paid && <><label className="flex items-center gap-2 text-gray-700">Expected arrival<input type="date" className={input} value={eta} onChange={(e) => setEta(e.target.value)} /></label><Button size="sm" disabled={busy} onClick={() => act({ action: "ordered", eta })}>Ordered from Martin</Button></>}
        {o.status === "ordered" && <Button size="sm" disabled={busy} onClick={() => act({ action: "transit" })}>It&apos;s on the water</Button>}
        {["ordered", "transit"].includes(o.status) && <label className="flex items-center gap-2 text-gray-700">Expected arrival<input type="date" className={input} value={eta} onChange={(e) => setEta(e.target.value)} onBlur={() => { if (eta !== (o.eta ? String(o.eta).slice(0, 10) : "")) act({ action: "eta", eta }); }} /></label>}
        {["won", "ordered"].includes(o.status) ? <label className="flex items-center gap-2 text-gray-700">Goes<select className={input} disabled={busy} value={o.shipVia} onChange={(e) => act({ action: "route", shipVia: e.target.value })}><option value="cd">Through C&amp;D (Shayla)</option><option value="direct">Straight to the customer</option></select></label> : <span className="text-gray-700">{o.shipVia === "cd" ? "Through C&D" : "Straight to the customer"}</span>}
        {o.status === "transit" && shaylas && <span className="text-gray-700">On Shayla&apos;s list as {o.shipment.number}. It moves to Shipped when she ships it.</span>}
        {o.status === "transit" && !shaylas && <><input aria-label="Carrier" placeholder="Carrier" className={`${input} w-32`} value={carrier} onChange={(e) => setCarrier(e.target.value)} /><input aria-label="Tracking number" placeholder="Tracking #" className={`${input} w-44`} value={tracking} onChange={(e) => setTracking(e.target.value)} /><Button size="sm" disabled={busy} onClick={() => act({ action: "shipped", carrier, tracking })}>Shipped to customer</Button></>}
        {o.status === "shipped" && (o.carrier || o.tracking) && <span className="text-gray-700">{[o.carrier, o.tracking].filter(Boolean).join(" ")}</span>}
        {canUndo && <button type="button" disabled={busy} onClick={() => { if (window.confirm(`Turn ${o.number} back into an estimate?${inv?.status === "draft" ? ` Draft invoice ${inv.number} is cancelled.` : ""}`)) act({ action: "undo" }); }} className="ml-auto text-gray-600 underline">Back to estimate</button>}
      </div>
      {err && <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
    </article>
  );
}
