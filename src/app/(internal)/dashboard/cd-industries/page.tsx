"use client";

// C&D Industries (Benjy 12/11/26): items sourced through Martin, sold to C&D customers.
// Everything happens on this page: prices, estimates, orders. No job tickets, no plant.
import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { PriceList } from "@/components/cdi/price-list";
import { Estimates } from "@/components/cdi/estimates";
import { Orders } from "@/components/cdi/orders";
import { IS_ESTIMATE, type CdiItemT } from "@/lib/cdi";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type CdiData = { items: CdiItemT[]; orders: any[]; people: { id: string; name: string }[]; me: { id: string; name: string; email: string }; owner: boolean };

export default function CdIndustriesPage() {
  const [d, setD] = useState<CdiData | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<"prices" | "estimates" | "orders">("estimates");
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/cdi"); const x = await r.json();
      if (!r.ok) setErr(x.error || "Could not load"); else { setD(x); setErr(""); }
    } catch { setErr("Could not load. Check the connection and reload the page."); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!d) return err ? <div className="rounded-md bg-red-50 p-4 text-sm text-red-700">{err}</div> : <div className="flex justify-center p-16"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>;
  const open = d.orders.filter((o) => ["won", "ordered", "transit"].includes(o.status)).length;
  const est = d.orders.filter((o) => IS_ESTIMATE.includes(o.status) && o.status !== "lost").length;
  return (
    <div className="space-y-5">
      <div><h1 className="text-2xl font-bold text-gray-900">C&amp;D Industries</h1><p className="text-sm text-gray-600">Sourced items for C&amp;D customers</p></div>
      <div className="flex gap-1 border-b border-gray-200" role="tablist">
        {([["estimates", "Estimates", est], ["orders", "Orders", open], ["prices", "Price list", 0]] as const).map(([k, l, n]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`-mb-px border-b-2 px-4 py-2 text-sm ${tab === k ? "border-brand-600 font-semibold text-brand-700" : "border-transparent text-gray-600 hover:text-gray-900"}`}>{l}{n > 0 && <span className="ml-1.5 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700">{n}</span>}</button>
        ))}
      </div>
      {tab === "prices" ? <PriceList d={d} reload={load} /> : tab === "orders" ? <Orders d={d} reload={load} /> : <Estimates d={d} reload={load} onOrder={() => setTab("orders")} />}
    </div>
  );
}
