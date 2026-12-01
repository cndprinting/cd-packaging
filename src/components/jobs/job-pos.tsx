"use client";

// Outside purchase orders on a job (Carrie 12/1/26). Same fields as the FileMaker
// PO; prints on its own page. During December the CSR makes the PO in FileMaker
// first and uses the same PO # here, so the two match (Benjy 12/1).
import { useEffect, useState } from "react";
import { Plus, Printer, Pencil, X } from "lucide-react";

type Line = { qty: string; description: string; unitCost: string; amount: string };
type Po = any;
const inp = "h-9 w-full rounded-md border border-gray-300 px-2 text-sm focus:border-brand-500 focus:outline-none";
const lab = "block text-xs font-medium text-gray-600";
const usd = (n: number | null | undefined) => (n === null || n === undefined ? "" : `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const blankLines = (): Line[] => Array.from({ length: 5 }, () => ({ qty: "", description: "", unitCost: "", amount: "" }));
const autoAmt = (l: Line) => { const q = parseFloat(l.qty.replace(/,/g, "")), c = parseFloat(l.unitCost.replace(/[$,]/g, "")); return Number.isFinite(q) && Number.isFinite(c) ? Math.round(q * c * 100) / 100 : null; };
const lineAmt = (l: Line) => (l.amount.trim() ? parseFloat(l.amount.replace(/[$,]/g, "")) || 0 : autoAmt(l) || 0);

const EMPTY = { id: "", poNumber: "", vendor: "", vendorNumber: "", accountNumber: "", vendorPhone: "", vendorFax: "", vendorCell: "", vendorEmail: "", expectedDate: "", notes: "" };

export function JobPurchaseOrders({ jobId }: { jobId: string }) {
  const [pos, setPos] = useState<Po[]>([]);
  const [next, setNext] = useState("");
  const [vendors, setVendors] = useState<any[]>([]);
  const [f, setF] = useState<typeof EMPTY | null>(null);
  const [lines, setLines] = useState<Line[]>(blankLines());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const load = () => fetch(`/api/purchase-orders?jobId=${jobId}`).then((r) => r.json()).then((d) => { setPos(d.purchaseOrders || []); setNext(d.nextNumber || ""); }).catch(() => {});
  useEffect(() => { load(); fetch("/api/purchase-orders?vendors=1").then((r) => r.json()).then((d) => setVendors(d.vendors || [])).catch(() => {}); }, [jobId]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (po?: Po) => {
    setErr("");
    if (!po) { setF({ ...EMPTY, poNumber: next }); setLines(blankLines()); return; }
    setF({ ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, po[k] ?? ""])), expectedDate: po.expectedDate ? String(po.expectedDate).slice(0, 10) : "" } as any);
    const ls: Line[] = (po.lines || []).map((l: any) => {
      const row: Line = { qty: l.qty || "", description: l.description || "", unitCost: l.unitCost === null || l.unitCost === undefined ? "" : String(l.unitCost), amount: "" };
      // Show the amount only when it was typed (differs from qty x unit cost).
      if (l.amount !== null && l.amount !== undefined && l.amount !== autoAmt(row)) row.amount = String(l.amount);
      return row;
    });
    setLines([...ls, ...blankLines()].slice(0, 5));
  };
  // The next number may arrive after "New PO" was clicked.
  useEffect(() => { if (next) setF((p) => (p && !p.id && !p.poNumber ? { ...p, poNumber: next } : p)); }, [next]);
  const set = (k: keyof typeof EMPTY, v: string) => setF((p) => (p ? { ...p, [k]: v } : p));
  const pickVendor = (name: string) => {
    const v = vendors.find((x) => x.vendor.toLowerCase() === name.trim().toLowerCase());
    setF((p) => (p ? { ...p, vendor: name, ...(v ? { vendorNumber: p.vendorNumber || v.vendorNumber || "", accountNumber: p.accountNumber || v.accountNumber || "", vendorPhone: p.vendorPhone || v.vendorPhone || "", vendorFax: p.vendorFax || v.vendorFax || "", vendorCell: p.vendorCell || v.vendorCell || "", vendorEmail: p.vendorEmail || v.vendorEmail || "" } : {}) } : p));
  };
  const setLine = (i: number, k: keyof Line, v: string) => setLines((ls) => ls.map((l, x) => (x === i ? { ...l, [k]: v } : l)));
  const total = lines.reduce((t, l) => t + lineAmt(l), 0);

  const save = async () => {
    if (!f) return;
    setBusy(true); setErr("");
    try {
      const body = { ...f, jobId, lines: lines.map((l) => ({ ...l, amount: l.amount.trim() || autoAmt(l) })) };
      const r = await fetch(f.id ? `/api/purchase-orders/${f.id}` : "/api/purchase-orders", { method: f.id ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json();
      if (!r.ok) { setErr(d.error || "Could not save"); return; }
      setF(null); await load();
    } catch { setErr("Could not save"); } finally { setBusy(false); }
  };
  const cancelPo = async (po: Po) => {
    if (!confirm(`Cancel PO ${po.poNumber}? It stays on file marked cancelled.`)) return;
    await fetch(`/api/purchase-orders/${po.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "cancelled" }) });
    load();
  };

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4" id="purchase-orders">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-semibold text-gray-900">Outside purchase orders</h3>
          <p className="mt-0.5 text-xs text-gray-500">Prints like the FileMaker PO. Until we switch over, use the same PO # FileMaker gave it.</p>
        </div>
        {!f && <button type="button" onClick={() => open()} className="inline-flex items-center gap-1 rounded-md border border-brand-600 px-3 py-1.5 text-sm font-medium text-brand-700 hover:bg-brand-50"><Plus className="h-4 w-4" />New PO</button>}
      </div>

      {pos.length > 0 && (
        <table className="mt-3 w-full text-sm">
          <thead><tr className="text-left text-xs text-gray-500"><th className="py-1 pr-2">PO #</th><th className="pr-2">Vendor</th><th className="pr-2">For</th><th className="pr-2 text-right">Total</th><th /></tr></thead>
          <tbody>{pos.map((po) => (
            <tr key={po.id} className={`border-t ${po.status === "cancelled" ? "text-gray-400 line-through" : ""}`}>
              <td className="py-1.5 pr-2 font-semibold">{po.poNumber}</td>
              <td className="pr-2">{po.vendor}</td>
              <td className="max-w-[260px] truncate pr-2 text-gray-600">{(po.lines || [])[0]?.description?.split("\n")[0] || ""}</td>
              <td className="pr-2 text-right">{usd(po.totalAmount)}</td>
              <td className="whitespace-nowrap text-right no-underline">
                <a href={`/print/purchase-order/${po.id}`} target="_blank" rel="noreferrer" className="mr-2 inline-flex items-center gap-1 text-xs text-brand-700 hover:underline"><Printer className="h-3.5 w-3.5" />Print</a>
                {po.status !== "cancelled" && <><button type="button" onClick={() => open(po)} className="mr-2 inline-flex items-center gap-1 text-xs text-gray-600 hover:underline"><Pencil className="h-3.5 w-3.5" />Edit</button>
                <button type="button" onClick={() => cancelPo(po)} className="text-xs text-gray-400 hover:text-red-600">Cancel</button></>}
                {po.status === "cancelled" && <span className="text-xs no-underline">cancelled</span>}
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}

      {f && (
        <div className="mt-3 space-y-3 rounded-md border border-gray-200 bg-gray-50 p-3">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <label className="block"><span className={lab}>PO #</span><input aria-label="PO number" value={f.poNumber} onChange={(e) => set("poNumber", e.target.value)} className={`mt-1 ${inp} font-semibold`} inputMode="numeric" /><span className="mt-0.5 block text-[11px] text-gray-500">Same # as FileMaker</span></label>
            <label className="col-span-1 block md:col-span-2"><span className={lab}>Vendor</span><input aria-label="Vendor" list="po-vendors" value={f.vendor} onChange={(e) => pickVendor(e.target.value)} className={`mt-1 ${inp}`} placeholder="mybinding.com" /></label>
            <datalist id="po-vendors">{vendors.map((v) => <option key={v.vendor} value={v.vendor} />)}</datalist>
            <label className="block"><span className={lab}>Due</span><input aria-label="PO due date" type="date" value={f.expectedDate} onChange={(e) => set("expectedDate", e.target.value)} className={`mt-1 ${inp}`} /></label>
            <label className="block"><span className={lab}>Vendor No.</span><input value={f.vendorNumber} onChange={(e) => set("vendorNumber", e.target.value)} className={`mt-1 ${inp}`} /></label>
            <label className="block"><span className={lab}>Account #</span><input value={f.accountNumber} onChange={(e) => set("accountNumber", e.target.value)} className={`mt-1 ${inp}`} /></label>
            <label className="block"><span className={lab}>Phone</span><input value={f.vendorPhone} onChange={(e) => set("vendorPhone", e.target.value)} className={`mt-1 ${inp}`} /></label>
            <label className="block"><span className={lab}>Fax</span><input value={f.vendorFax} onChange={(e) => set("vendorFax", e.target.value)} className={`mt-1 ${inp}`} /></label>
            <label className="block"><span className={lab}>Cell #</span><input value={f.vendorCell} onChange={(e) => set("vendorCell", e.target.value)} className={`mt-1 ${inp}`} /></label>
            <label className="col-span-1 block md:col-span-3"><span className={lab}>Email</span><input value={f.vendorEmail} onChange={(e) => set("vendorEmail", e.target.value)} className={`mt-1 ${inp}`} /></label>
          </div>

          <div>
            <div className="grid grid-cols-12 gap-2 text-xs font-medium text-gray-600"><span className="col-span-2">Qty</span><span className="col-span-6">Description</span><span className="col-span-2">Unit cost</span><span className="col-span-2">Amount</span></div>
            {lines.map((l, i) => (
              <div key={i} className="mt-1.5 grid grid-cols-12 gap-2">
                <input aria-label={`Line ${i + 1} quantity`} value={l.qty} onChange={(e) => setLine(i, "qty", e.target.value)} className={`col-span-2 ${inp}`} />
                <textarea aria-label={`Line ${i + 1} description`} value={l.description} onChange={(e) => setLine(i, "description", e.target.value)} rows={l.description.split("\n").length > 2 || i === 0 ? 3 : 1} className="col-span-6 w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm" placeholder={i === 0 ? "What we're buying, item #, sizes, instructions..." : ""} />
                <input aria-label={`Line ${i + 1} unit cost`} value={l.unitCost} onChange={(e) => setLine(i, "unitCost", e.target.value)} className={`col-span-2 ${inp}`} inputMode="decimal" placeholder="$0.00" />
                <input aria-label={`Line ${i + 1} amount`} value={l.amount} onChange={(e) => setLine(i, "amount", e.target.value)} className={`col-span-2 ${inp}`} inputMode="decimal" placeholder={autoAmt(l) !== null ? usd(autoAmt(l)) : ""} />
              </div>
            ))}
          </div>

          <div className="grid gap-3 md:grid-cols-[1fr_180px]">
            <label className="block"><span className={lab}>Notes to vendor</span><textarea aria-label="Notes to vendor" value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={3} className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm" /></label>
            <div className="flex flex-col items-end justify-end"><span className="text-xs text-gray-500">Total</span><span className="text-2xl font-bold text-gray-900">{usd(total)}</span></div>
          </div>
          {err && <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setF(null)} className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700"><X className="h-4 w-4" />Close</button>
            <button type="button" disabled={busy} onClick={save} className="rounded-md bg-brand-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">{busy ? "Saving..." : f.id ? "Save PO" : "Create PO"}</button>
          </div>
        </div>
      )}
    </div>
  );
}
