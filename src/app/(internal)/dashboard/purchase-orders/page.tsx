"use client";

// Purchase Orders: every PO C&D makes, for a job or not (Carrie 12/1/26; demo feedback
// 12/4/26: the one purchasing system). Searchable by PO #, vendor or job # ("these numbers
// are referenced a lot"). Job POs are best made from the job's Outside services card so
// they cover the right line; supplies, materials and other company buys are made here.
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Search, Printer, Plus } from "lucide-react";
import { PoForm, EMPTY, blankLines, blankPaper, autoAmt, lineAmt, pill, PO_STATUS, type Line } from "@/components/jobs/job-pos";

const usd = (n: any) => `$${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (v: any) => (v ? new Date(v).toLocaleDateString("en-US") : "");
const CATS: [string, string][] = [["supplies", "Supplies"], ["materials", "Materials"], ["paper", "Paper"], ["ink", "Ink"], ["die", "Dies"], ["outside_service", "Outside service"], ["other", "Other"]];
const catLabel = (c: string) => CATS.find(([k]) => k === c)?.[1] || "";
const inp = "h-9 w-full rounded-md border border-gray-300 px-2 text-sm focus:border-brand-500 focus:outline-none";

export default function PurchaseOrdersPage() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [scope, setScope] = useState("");
  const [pos, setPos] = useState<any[] | null>(null);
  const [next, setNext] = useState("");
  const [canEdit, setCanEdit] = useState(false);
  const [vendors, setVendors] = useState<any[]>([]);
  const [f, setF] = useState<typeof EMPTY | null>(null);
  const [extra, setExtra] = useState({ category: "supplies", jobNumber: "" });
  const [lines, setLines] = useState<Line[]>(blankLines());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);
  const [rec, setRec] = useState<{ id: string; actualAmount: string; vendorInvoiceNumber: string; receivedDate: string } | null>(null);
  const patch = async (id: string, body: any) => {
    setBusy(true); setErr("");
    const r = await fetch(`/api/purchase-orders/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const d = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) { setErr(d.error || "Could not save"); return false; }
    setTick((t) => t + 1); return true;
  };
  useEffect(() => {
    const t = setTimeout(() => {
      const u = new URLSearchParams({ q: q.trim(), status, scope });
      fetch(`/api/purchase-orders?${u}`).then((r) => r.json()).then((d) => { setPos(d.purchaseOrders || []); setNext(d.nextNumber || ""); setCanEdit(!!d.canEdit); }).catch(() => setPos([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, status, scope, tick]);
  useEffect(() => { fetch("/api/purchase-orders?vendors=1").then((r) => r.json()).then((d) => setVendors(d.vendors || [])).catch(() => {}); }, []);

  const set = (k: keyof typeof EMPTY, v: string) => setF((p) => (p ? { ...p, [k]: v } : p));
  const pickVendor = (name: string) => {
    const v = vendors.find((x) => x.vendor.toLowerCase() === name.trim().toLowerCase());
    setF((p) => (p ? { ...p, vendor: name, vendorCompanyId: v?.vendorCompanyId || "", ...(v ? { vendorNumber: p.vendorNumber || v.vendorNumber || "", accountNumber: p.accountNumber || v.accountNumber || "", vendorPhone: p.vendorPhone || v.vendorPhone || "", vendorFax: p.vendorFax || v.vendorFax || "", vendorCell: p.vendorCell || v.vendorCell || "", vendorEmail: p.vendorEmail || v.vendorEmail || "" } : {}) } : p));
  };
  const setLine = (i: number, k: keyof Line, v: string) => setLines((ls) => ls.map((l, x) => (x === i ? { ...l, [k]: v } : l)));
  const save = async () => {
    if (!f) return;
    setBusy(true); setErr("");
    try {
      const body = { ...f, category: extra.category, lines: lines.map((l) => ({ ...l, amount: l.amount.trim() || autoAmt(l) })) };
      let r = await fetch("/api/purchase-orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      let d = await r.json();
      if (r.ok && extra.jobNumber.trim()) {
        // Put it on a job by number (same rules as editing a PO).
        r = await fetch(`/api/purchase-orders/${d.purchaseOrder.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, poNumber: undefined, jobNumber: extra.jobNumber }) });
        d = await r.json();
        if (!r.ok) { setErr(`PO saved, but not put on the job: ${d.error || "error"}`); setF(null); setTick((t) => t + 1); return; }
      }
      if (!r.ok) { setErr(d.error || "Could not save"); return; }
      setF(null); setTick((t) => t + 1);
    } catch { setErr("Could not save"); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Purchase Orders</h1>
          <p className="text-sm text-gray-500">Every PO, for a job or not. For a job, make it from the job&apos;s <b>Outside services &amp; purchase orders</b> card so it covers the right line. Next number: <b>{next}</b>. Until we switch over, use the same # FileMaker gave it.</p>
        </div>
        {canEdit && !f && <button type="button" onClick={() => { setErr(""); setExtra({ category: "supplies", jobNumber: "" }); setLines(blankLines()); setF({ ...EMPTY, poNumber: next }); }} className="inline-flex items-center gap-1 rounded-md bg-brand-600 px-3 py-2 text-sm font-medium text-white hover:bg-brand-700"><Plus className="h-4 w-4" />New PO</button>}
        {canEdit && !f && <button type="button" onClick={() => { setErr(""); setExtra({ category: "paper", jobNumber: "" }); setLines(blankPaper()); setF({ ...EMPTY, poNumber: next }); }} className="inline-flex items-center gap-1 rounded-md border border-brand-600 px-3 py-2 text-sm font-medium text-brand-700 hover:bg-brand-50"><Plus className="h-4 w-4" />New paper PO</button>}
      </div>

      {f && (
        <div className="rounded-lg border border-gray-200 bg-white p-4">
          <h2 className="font-semibold text-gray-900">{extra.category === "paper" ? "New paper purchase order" : "New purchase order"}</h2>
          <PoForm f={f} set={set} pickVendor={pickVendor} lines={lines} setLine={setLine} addLine={() => setLines((ls) => [...ls, ...blankPaper(1)])} total={lines.reduce((t, l) => t + lineAmt(l), 0)} busy={busy} onSave={save} onClose={() => setF(null)}
            extra={<>
              <label className="block"><span className="block text-xs font-medium text-gray-600">For</span><select aria-label="What the PO is for" value={extra.category} onChange={(e) => { const c = e.target.value; if ((c === "paper") !== (extra.category === "paper")) setLines(c === "paper" ? blankPaper() : blankLines()); setExtra({ ...extra, category: c }); }} className={`mt-1 ${inp}`}>{CATS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
              <label className="block"><span className="block text-xs font-medium text-gray-600">Job # (optional)</span><input aria-label="Job number (optional)" value={extra.jobNumber} onChange={(e) => setExtra({ ...extra, jobNumber: e.target.value })} className={`mt-1 ${inp}`} placeholder="Leave blank if not for a job" /></label>
            </>} />
          <datalist id="po-vendors">{vendors.map((v) => <option key={v.vendor} value={v.vendor} />)}</datalist>
        </div>
      )}
      {err && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-md">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
          <input aria-label="Search purchase orders" value={q} onChange={(e) => setQ(e.target.value)} placeholder="PO #, vendor or job #" className="h-10 w-full rounded-md border border-gray-300 pl-9 pr-3 text-sm focus:border-brand-500 focus:outline-none" />
        </div>
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className="h-10 rounded-md border border-gray-300 px-2 text-sm"><option value="">All statuses</option><option value="open">Open (not received)</option><option value="received">Received</option><option value="cancelled">Cancelled</option></select>
        <select aria-label="Job or general" value={scope} onChange={(e) => setScope(e.target.value)} className="h-10 rounded-md border border-gray-300 px-2 text-sm"><option value="">Job and general</option><option value="job">For a job</option><option value="general">Not for a job</option></select>
      </div>
      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs text-gray-500"><tr><th className="px-3 py-2">PO #</th><th className="px-3 py-2">Date</th><th className="px-3 py-2">Vendor</th><th className="px-3 py-2">For</th><th className="px-3 py-2">Job</th><th className="px-3 py-2">Due</th><th className="px-3 py-2 text-right">Total</th><th className="px-3 py-2 text-right">Billed</th><th className="px-3 py-2">Status</th><th className="px-3 py-2" /></tr></thead>
          <tbody>
            {pos === null && <tr><td colSpan={10} className="px-3 py-6 text-center text-gray-400">Loading...</td></tr>}
            {pos?.length === 0 && <tr><td colSpan={10} className="px-3 py-6 text-center text-gray-400">{q || status || scope ? "No POs match." : "No POs yet."}</td></tr>}
            {pos?.map((p) => (<React.Fragment key={p.id}>
              <tr className={`border-t ${p.status === "cancelled" ? "text-gray-400" : ""}`}>
                <td className="px-3 py-2 font-semibold">{p.poNumber}</td>
                <td className="px-3 py-2">{day(p.orderDate || p.createdAt)}</td>
                <td className="px-3 py-2">{p.vendor}</td>
                <td className="max-w-[280px] px-3 py-2 text-gray-600"><div className="truncate">{(p.lines || [])[0]?.description?.split(/\n/)[0] || ""}</div>{p.category && <div className="text-xs text-gray-400">{catLabel(p.category)}</div>}</td>
                <td className="px-3 py-2">{p.job ? <Link href={`/dashboard/jobs/${p.jobId}#purchase-orders`} className="text-brand-700 hover:underline">{p.job.jobNumber}</Link> : <span className="text-xs text-gray-400">Not for a job</span>}<div className="text-xs text-gray-500">{p.job?.customer || ""}</div></td>
                <td className="px-3 py-2">{day(p.expectedDate)}</td>
                <td className="px-3 py-2 text-right">{usd(p.totalAmount)}</td>
                <td className="px-3 py-2 text-right">{p.status === "received" ? usd(p.actualAmount ?? p.totalAmount) : ""}</td>
                <td className="px-3 py-2">{pill(PO_STATUS, p.status)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  {canEdit && p.status === "ordered" && <button type="button" onClick={() => setRec({ id: p.id, actualAmount: p.totalAmount ? String(p.totalAmount) : "", vendorInvoiceNumber: "", receivedDate: new Date().toISOString().slice(0, 10) })} className="mr-3 text-xs font-medium text-green-700 hover:underline">Receive</button>}
                  {canEdit && p.status === "ordered" && <button type="button" onClick={() => confirm(`Cancel PO ${p.poNumber}? It stays on file marked cancelled.`) && patch(p.id, { status: "cancelled" })} className="mr-3 text-xs text-gray-400 hover:text-red-600">Cancel</button>}
                  <a href={`/print/purchase-order/${p.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-brand-700 hover:underline"><Printer className="h-3.5 w-3.5" />Print</a>
                </td>
              </tr>
              {rec && rec.id === p.id && (
                <tr className="bg-green-50"><td colSpan={10} className="px-3 py-2">
                  <div className="flex flex-wrap items-end gap-3">
                    <span className="text-sm font-medium text-gray-800">Receive PO {p.poNumber}</span>
                    <label className="block"><span className="block text-xs text-gray-600">Vendor billed</span><input aria-label="Amount the vendor billed" value={rec.actualAmount} onChange={(e) => setRec({ ...rec, actualAmount: e.target.value })} className={`${inp} w-32`} inputMode="decimal" /></label>
                    <label className="block"><span className="block text-xs text-gray-600">Vendor invoice #</span><input aria-label="Vendor invoice number" value={rec.vendorInvoiceNumber} onChange={(e) => setRec({ ...rec, vendorInvoiceNumber: e.target.value })} className={`${inp} w-36`} /></label>
                    <label className="block"><span className="block text-xs text-gray-600">Received</span><input aria-label="Date received" type="date" value={rec.receivedDate} onChange={(e) => setRec({ ...rec, receivedDate: e.target.value })} className={`${inp} w-40`} /></label>
                    <button type="button" onClick={() => setRec(null)} className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-700">Cancel</button>
                    <button type="button" disabled={busy} onClick={async () => { if (await patch(p.id, { action: "receive", ...rec })) setRec(null); }} className="rounded-md bg-green-700 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-50">Received</button>
                  </div>
                </td></tr>
              )}
            </React.Fragment>))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
