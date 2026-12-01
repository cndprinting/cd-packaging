"use client";

// All outside purchase orders, searchable by PO #, vendor or job # (Carrie 12/1/26:
// "these numbers are referenced a lot to help find information").
import { useEffect, useState } from "react";
import Link from "next/link";
import { Search, Printer } from "lucide-react";

const usd = (n: any) => `$${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (v: any) => (v ? new Date(v).toLocaleDateString("en-US") : "");

export default function PurchaseOrdersPage() {
  const [q, setQ] = useState("");
  const [pos, setPos] = useState<any[] | null>(null);
  const [next, setNext] = useState("");
  useEffect(() => {
    const t = setTimeout(() => {
      fetch(`/api/purchase-orders?q=${encodeURIComponent(q.trim())}`).then((r) => r.json()).then((d) => { setPos(d.purchaseOrders || []); setNext(d.nextNumber || ""); }).catch(() => setPos([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Purchase Orders</h1>
        <p className="text-sm text-gray-500">Outside vendor POs. Make a new one from the job (Outside purchase orders). Next number: <b>{next}</b>. Until we switch over, use the same # FileMaker gave it.</p>
      </div>
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
        <input aria-label="Search purchase orders" value={q} onChange={(e) => setQ(e.target.value)} placeholder="PO #, vendor or job #" className="h-10 w-full rounded-md border border-gray-300 pl-9 pr-3 text-sm focus:border-brand-500 focus:outline-none" />
      </div>
      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs text-gray-500"><tr><th className="px-3 py-2">PO #</th><th className="px-3 py-2">Date</th><th className="px-3 py-2">Vendor</th><th className="px-3 py-2">For</th><th className="px-3 py-2">Job</th><th className="px-3 py-2 text-right">Total</th><th className="px-3 py-2" /></tr></thead>
          <tbody>
            {pos === null && <tr><td colSpan={7} className="px-3 py-6 text-center text-gray-400">Loading...</td></tr>}
            {pos?.length === 0 && <tr><td colSpan={7} className="px-3 py-6 text-center text-gray-400">{q ? "No POs match." : "No POs yet."}</td></tr>}
            {pos?.map((p) => (
              <tr key={p.id} className={`border-t ${p.status === "cancelled" ? "text-gray-400" : ""}`}>
                <td className="px-3 py-2 font-semibold">{p.poNumber}{p.status === "cancelled" && <span className="ml-1 text-xs font-normal">(cancelled)</span>}</td>
                <td className="px-3 py-2">{day(p.orderDate || p.createdAt)}</td>
                <td className="px-3 py-2">{p.vendor}</td>
                <td className="max-w-[280px] truncate px-3 py-2 text-gray-600">{(p.lines || [])[0]?.description?.split("\n")[0] || ""}</td>
                <td className="px-3 py-2">{p.job ? <Link href={`/dashboard/jobs/${p.jobId}#purchase-orders`} className="text-brand-700 hover:underline">{p.job.jobNumber}</Link> : ""}<div className="text-xs text-gray-500">{p.job?.customer || ""}</div></td>
                <td className="px-3 py-2 text-right">{usd(p.totalAmount)}</td>
                <td className="px-3 py-2 text-right"><a href={`/print/purchase-order/${p.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-brand-700 hover:underline"><Printer className="h-3.5 w-3.5" />Print</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
