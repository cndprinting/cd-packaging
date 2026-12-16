"use client";

// Outside services & purchase orders on a job: one card (demo feedback 12/4/26).
// The lines say what the job needs bought and what it was estimated to cost; each line
// gets a PO from here (or is linked to one already made). The PO module is the one
// record of every PO (Purchase Orders page); this card is the job's view into it.
// POs print like the FileMaker PO; during December use the PO # FileMaker gave (Benjy 12/1).
import React, { useEffect, useState } from "react";
import { Plus, Printer, Pencil, X, Link2, PackageCheck, Trash2 } from "lucide-react";
import { PAPER_KINDS, PAPER_LINES, PAPER_TYPES, isPaperPo, paperAmount } from "@/lib/paper-po";

export type Line = { qty: string; description: string; unitCost: string; amount: string; perM?: boolean; size?: string; kind?: string; type?: string; out?: string; cut?: string };
type Po = any;
const inp = "h-9 w-full rounded-md border border-gray-300 px-2 text-sm focus:border-brand-500 focus:outline-none";
const lab = "block text-xs font-medium text-gray-600";
const usd = (n: number | null | undefined) => (n === null || n === undefined ? "" : `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const blankLines = (): Line[] => Array.from({ length: 5 }, () => ({ qty: "", description: "", unitCost: "", amount: "" }));
export const blankPaper = (n = 4): Line[] => Array.from({ length: n }, () => ({ qty: "", description: "", unitCost: "", amount: "", perM: true, size: "", kind: "", type: "", out: "", cut: "" }));
export const autoAmt = (l: Line) => { const q = parseFloat(l.qty.replace(/,/g, "")), c = parseFloat(l.unitCost.replace(/[$,]/g, "")); return Number.isFinite(q) && Number.isFinite(c) ? (l.perM ? paperAmount(q, c) : Math.round(q * c * 100) / 100) : null; };
export const lineAmt = (l: Line) => (l.amount.trim() ? parseFloat(l.amount.replace(/[$,]/g, "")) || 0 : autoAmt(l) || 0);
const day = (v: any) => (v ? new Date(v).toLocaleDateString("en-US", { timeZone: "UTC" }) : "");

const LINE_CATS: [string, string][] = [["outside_service", "Outside service"], ["paper", "Paper"], ["ink", "Ink"], ["cutting_die", "Cutting die"], ["foil_die", "Foil die"], ["other", "Other"]];
const catLabel = (c: string) => LINE_CATS.find(([k]) => k === String(c).toLowerCase())?.[1] || c;
export const PO_STATUS: Record<string, [string, string]> = {
  ordered: ["Ordered", "bg-amber-100 text-amber-800"], partial: ["Partly in", "bg-amber-100 text-amber-800"],
  received: ["Received", "bg-green-100 text-green-800"], cancelled: ["Cancelled", "bg-gray-100 text-gray-500"],
};
const LINE_STATUS: Record<string, [string, string]> = { needed: ["Needed", "bg-red-100 text-red-700"], ordered: ["Ordered", "bg-amber-100 text-amber-800"], received: ["Received", "bg-green-100 text-green-800"] };
export const pill = (m: Record<string, [string, string]>, s: string) => { const [t, c] = m[String(s).toLowerCase()] || [s, "bg-gray-100 text-gray-600"]; return <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${c}`}>{t}</span>; };

export const EMPTY = { id: "", poNumber: "", vendor: "", vendorCompanyId: "", vendorNumber: "", accountNumber: "", vendorPhone: "", vendorFax: "", vendorCell: "", vendorEmail: "", expectedDate: "", notes: "" };
const NEW_LINE = { id: "", category: "outside_service", description: "", vendor: "", estimatedCost: "" };

export function JobPurchaseOrders({ jobId }: { jobId: string }) {
  const [pos, setPos] = useState<Po[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [costs, setCosts] = useState<any>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [next, setNext] = useState("");
  const [vendors, setVendors] = useState<any[]>([]);
  const [f, setF] = useState<typeof EMPTY | null>(null);
  const [forLines, setForLines] = useState<string[]>([]);
  const [lines, setLines] = useState<Line[]>(blankLines());
  const [li, setLi] = useState<typeof NEW_LINE | null>(null);
  const [linking, setLinking] = useState<{ lineId: string; options: any[]; pick: string } | null>(null);
  const [receiving, setReceiving] = useState<{ id: string; poNumber: string; actualAmount: string; vendorInvoiceNumber: string; receivedDate: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const load = () => fetch(`/api/purchase-orders?jobId=${jobId}`).then((r) => r.json()).then((d) => {
    setPos(d.purchaseOrders || []); setItems(d.lines || []); setCosts(d.costs || null); setNext(d.nextNumber || ""); setCanEdit(!!d.canEdit);
  }).catch(() => {});
  useEffect(() => {
    load();
    fetch("/api/purchase-orders?vendors=1").then((r) => r.json()).then((d) => setVendors(d.vendors || [])).catch(() => {});
    const again = () => load();
    window.addEventListener("gz-purchases", again); // "Flag for Purchasing" on the stock section
    return () => window.removeEventListener("gz-purchases", again);
  }, [jobId]); // eslint-disable-line react-hooks/exhaustive-deps

  const call = async (url: string, method: string, body?: any) => {
    setBusy(true); setErr("");
    try {
      const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(d.error || "Could not save"); return false; }
      await load(); return true;
    } catch { setErr("Could not save"); return false; } finally { setBusy(false); }
  };

  // ── PO form ──
  const open = (po?: Po, fromLine?: any, paper = /paper/i.test(fromLine?.category || "")) => {
    setErr(""); setLi(null); setLinking(null); setReceiving(null);
    if (!po) {
      const v = fromLine?.vendor ? vendors.find((x) => x.vendor.toLowerCase() === String(fromLine.vendor).toLowerCase()) : null;
      setF({ ...EMPTY, poNumber: next, vendor: fromLine?.vendor || "", ...(v ? { vendorCompanyId: v.vendorCompanyId || "", vendorNumber: v.vendorNumber || "", accountNumber: v.accountNumber || "", vendorPhone: v.vendorPhone || "", vendorFax: v.vendorFax || "", vendorCell: v.vendorCell || "", vendorEmail: v.vendorEmail || "" } : {}) });
      setForLines(fromLine ? [fromLine.id] : []);
      if (paper) setLines(fromLine ? [{ ...blankPaper(1)[0], description: fromLine.description || "" }, ...blankPaper(3)] : blankPaper());
      else setLines(fromLine ? [{ qty: "1", description: fromLine.description || "", unitCost: fromLine.estimatedCost ? String(fromLine.estimatedCost) : "", amount: "" }, ...blankLines()].slice(0, 5) : blankLines());
      return;
    }
    setForLines([]);
    setF({ ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, po[k] ?? ""])), expectedDate: po.expectedDate ? String(po.expectedDate).slice(0, 10) : "" } as any);
    const ls: Line[] = (po.lines || []).map((l: any) => {
      const row: Line = { qty: l.qty || "", description: l.description || "", unitCost: l.unitCost === null || l.unitCost === undefined ? "" : String(l.unitCost), amount: "", ...(l.perM ? { perM: true, size: l.size || "", kind: l.kind || "", type: l.type || "", out: l.out || "", cut: l.cut || "" } : {}) };
      // Show the amount only when it was typed (differs from qty x unit cost).
      if (l.amount !== null && l.amount !== undefined && l.amount !== autoAmt(row)) row.amount = String(l.amount);
      return row;
    });
    setLines(isPaperPo(po) ? [...ls, ...blankPaper(Math.max(0, 4 - ls.length))] : [...ls, ...blankLines()].slice(0, 5));
  };
  // The next number may arrive after "New PO" was clicked.
  useEffect(() => { if (next) setF((p) => (p && !p.id && !p.poNumber ? { ...p, poNumber: next } : p)); }, [next]);
  const set = (k: keyof typeof EMPTY, v: string) => setF((p) => (p ? { ...p, [k]: v } : p));
  const pickVendor = (name: string) => {
    const v = vendors.find((x) => x.vendor.toLowerCase() === name.trim().toLowerCase());
    setF((p) => (p ? { ...p, vendor: name, vendorCompanyId: v?.vendorCompanyId || "", ...(v ? { vendorNumber: p.vendorNumber || v.vendorNumber || "", accountNumber: p.accountNumber || v.accountNumber || "", vendorPhone: p.vendorPhone || v.vendorPhone || "", vendorFax: p.vendorFax || v.vendorFax || "", vendorCell: p.vendorCell || v.vendorCell || "", vendorEmail: p.vendorEmail || v.vendorEmail || "" } : {}) } : p));
  };
  const setLine = (i: number, k: keyof Line, v: string) => setLines((ls) => ls.map((l, x) => (x === i ? { ...l, [k]: v } : l)));
  const total = lines.reduce((t, l) => t + lineAmt(l), 0);
  const save = async () => {
    if (!f) return;
    const body = { ...f, ...(lines[0]?.perM ? { category: "paper" } : {}), jobId, serviceIds: forLines, lines: lines.map((l) => ({ ...l, amount: l.amount.trim() || autoAmt(l) })) };
    if (await call(f.id ? `/api/purchase-orders/${f.id}` : "/api/purchase-orders", f.id ? "PATCH" : "POST", body)) setF(null);
  };
  const cancelPo = async (po: Po) => {
    if (!confirm(`Cancel PO ${po.poNumber}? It stays on file marked cancelled, and its lines go back to Needed.`)) return;
    call(`/api/purchase-orders/${po.id}`, "PATCH", { status: "cancelled" });
  };

  // ── purchase lines ──
  const saveLine = async () => {
    if (!li) return;
    const body = { jobId, category: li.category, description: li.description, vendor: li.vendor, estimatedCost: li.estimatedCost };
    if (await call("/api/purchases", li.id ? "PUT" : "POST", li.id ? { id: li.id, ...body } : body)) setLi(null);
  };
  const startLink = async (line: any) => {
    setF(null); setLi(null); setReceiving(null); setErr("");
    const d = await fetch(`/api/purchase-orders?linkable=${jobId}`).then((r) => r.json()).catch(() => ({}));
    const options = d.purchaseOrders || [];
    setLinking({ lineId: line.id, options, pick: options[0]?.id || "" });
  };

  const live = pos.filter((p) => p.status !== "cancelled");
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4" id="purchase-orders">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-gray-900">Outside services &amp; purchase orders</h3>
          <p className="mt-0.5 text-xs text-gray-500">Ready to order? Click New PO and type it once. Add line is only for things you still need to buy and don&apos;t have a PO for yet. Every PO is also on the Purchase Orders page. Until we switch over, use the PO # FileMaker gave it.</p>
        </div>
        {canEdit && !f && !li && (
          <div className="flex gap-2">
            <button type="button" onClick={() => { setF(null); setLinking(null); setReceiving(null); setLi({ ...NEW_LINE }); }} className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"><Plus className="h-4 w-4" />Add line</button>
            <button type="button" onClick={() => open()} className="inline-flex items-center gap-1 rounded-md border border-brand-600 px-3 py-1.5 text-sm font-medium text-brand-700 hover:bg-brand-50"><Plus className="h-4 w-4" />New PO</button>
            <button type="button" onClick={() => open(undefined, undefined, true)} className="inline-flex items-center gap-1 rounded-md border border-brand-600 px-3 py-1.5 text-sm font-medium text-brand-700 hover:bg-brand-50"><Plus className="h-4 w-4" />New paper PO</button>
          </div>
        )}
      </div>

      {costs && (items.length > 0 || live.length > 0) && (
        <div className="mt-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
          <div className="rounded-md bg-gray-50 px-3 py-2"><div className="text-xs text-gray-500">Estimated</div><div className="font-semibold">{usd(costs.estimated)}</div></div>
          <div className="rounded-md bg-gray-50 px-3 py-2"><div className="text-xs text-gray-500">On POs (committed)</div><div className="font-semibold">{usd(costs.committed)}</div></div>
          <div className="rounded-md bg-gray-50 px-3 py-2"><div className="text-xs text-gray-500">Billed (received)</div><div className="font-semibold">{usd(costs.actual)}</div></div>
          <div className="rounded-md bg-gray-50 px-3 py-2"><div className="text-xs text-gray-500" title="What the ordered lines were estimated at vs what their POs cost">Over / under on what was ordered</div><div className={`font-semibold ${costs.variance > 0 ? "text-red-700" : costs.variance < 0 ? "text-green-700" : ""}`}>{costs.variance === null ? <span className="font-normal text-gray-400">Nothing ordered yet</span> : `${costs.variance > 0 ? "+" : ""}${usd(costs.variance)}`}</div></div>
        </div>
      )}

      {/* What the job needs bought */}
      {items.length > 0 && (
        <table className="mt-3 w-full text-sm">
          <thead><tr className="text-left text-xs text-gray-500"><th className="py-1 pr-2">Type</th><th className="pr-2">Vendor</th><th className="pr-2">Description</th><th className="pr-2 text-right">Est. cost</th><th className="pr-2">PO</th><th /></tr></thead>
          <tbody>{items.map((l) => {
            const po = l.purchaseOrderId ? pos.find((p) => p.id === l.purchaseOrderId) : null;
            return (
              <tr key={l.id} className="border-t align-top">
                <td className="py-1.5 pr-2 whitespace-nowrap text-gray-600">{catLabel(l.category)}</td>
                <td className="py-1.5 pr-2 text-gray-700">{l.vendor || ""}</td>
                <td className="py-1.5 pr-2">{l.description}</td>
                <td className="py-1.5 pr-2 text-right">{usd(l.estimatedCost)}</td>
                <td className="py-1.5 pr-2 whitespace-nowrap">{po ? <><a href={`#po-${po.id}`} className="font-semibold text-brand-700 hover:underline">{po.poNumber}</a> {pill(PO_STATUS, po.status)}</> : pill(LINE_STATUS, l.status)}</td>
                <td className="py-1.5 whitespace-nowrap text-right">
                  {canEdit && !po && <>
                    <button type="button" onClick={() => open(undefined, l)} className="mr-2 text-xs font-medium text-brand-700 hover:underline">Create PO</button>
                    <button type="button" onClick={() => startLink(l)} className="mr-2 inline-flex items-center gap-0.5 text-xs text-gray-600 hover:underline"><Link2 className="h-3.5 w-3.5" />Link PO</button>
                    <button type="button" onClick={() => { setF(null); setLinking(null); setLi({ id: l.id, category: String(l.category).toLowerCase(), description: l.description || "", vendor: l.vendor || "", estimatedCost: l.estimatedCost ? String(l.estimatedCost) : "" }); }} className="mr-2 text-xs text-gray-600 hover:underline">Edit</button>
                    {String(l.status).toLowerCase() !== "received" && <button type="button" title="No PO needed (e.g. paper from stock)" onClick={() => call("/api/purchases", "PUT", { id: l.id, status: String(l.status).toLowerCase() === "needed" ? "ordered" : "received" })} className="mr-2 text-xs text-gray-600 hover:underline">{String(l.status).toLowerCase() === "needed" ? "Mark ordered" : "Mark received"}</button>}
                    <button type="button" aria-label="Remove line" onClick={() => confirm("Remove this line?") && call(`/api/purchases?id=${l.id}`, "DELETE")} className="text-gray-400 hover:text-red-600"><Trash2 className="inline h-3.5 w-3.5" /></button>
                  </>}
                  {canEdit && po && po.status !== "received" && <button type="button" onClick={() => call(`/api/purchase-orders/${po.id}`, "PATCH", { action: "unlink", serviceId: l.id })} className="text-xs text-gray-500 hover:underline">Unlink</button>}
                </td>
              </tr>
            );
          })}</tbody>
        </table>
      )}
      {items.length === 0 && live.length === 0 && !li && !f && <p className="mt-3 text-sm text-gray-400">Nothing to buy for this job yet.</p>}

      {li && (
        <div className="mt-3 grid grid-cols-2 gap-3 rounded-md border border-gray-200 bg-gray-50 p-3 md:grid-cols-[160px_200px_1fr_130px]">
          <label className="block"><span className={lab}>Type</span><select aria-label="Line type" value={li.category} onChange={(e) => setLi({ ...li, category: e.target.value })} className={`mt-1 ${inp}`}>{LINE_CATS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
          <label className="block"><span className={lab}>Vendor</span><input aria-label="Line vendor" list="po-vendors" value={li.vendor} onChange={(e) => setLi({ ...li, vendor: e.target.value })} className={`mt-1 ${inp}`} /></label>
          <label className="block"><span className={lab}>Description</span><input aria-label="What is being bought" value={li.description} onChange={(e) => setLi({ ...li, description: e.target.value })} className={`mt-1 ${inp}`} placeholder="Window patching, foil stamping, UV coating..." /></label>
          <label className="block"><span className={lab}>Est. cost</span><input aria-label="Estimated cost" value={li.estimatedCost} onChange={(e) => setLi({ ...li, estimatedCost: e.target.value })} className={`mt-1 ${inp}`} inputMode="decimal" placeholder="$0.00" /></label>
          <div className="col-span-2 flex justify-end gap-2 md:col-span-4">
            <button type="button" onClick={() => setLi(null)} className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700">Cancel</button>
            <button type="button" disabled={busy || !li.description.trim()} onClick={saveLine} className="rounded-md bg-brand-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">{li.id ? "Save line" : "Add line"}</button>
          </div>
        </div>
      )}

      {linking && (
        <div className="mt-3 flex flex-wrap items-end gap-2 rounded-md border border-gray-200 bg-gray-50 p-3">
          {linking.options.length ? <>
            <label className="block min-w-[260px]"><span className={lab}>Which PO covers this line?</span>
              <select aria-label="PO to link" value={linking.pick} onChange={(e) => setLinking({ ...linking, pick: e.target.value })} className={`mt-1 ${inp}`}>
                {linking.options.map((p: any) => <option key={p.id} value={p.id}>{p.poNumber} · {p.vendor} · {usd(p.totalAmount)}{p.jobId ? "" : " (not on a job yet)"}</option>)}
              </select></label>
            <button type="button" disabled={busy || !linking.pick} onClick={async () => { if (await call(`/api/purchase-orders/${linking.pick}`, "PATCH", { action: "link", jobId, serviceIds: [linking.lineId] })) setLinking(null); }} className="rounded-md bg-brand-600 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-50">Link</button>
          </> : <span className="text-sm text-gray-600">No open POs on this job or without a job. Use Create PO instead.</span>}
          <button type="button" onClick={() => setLinking(null)} className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700">Close</button>
        </div>
      )}

      {/* The job's POs */}
      {pos.length > 0 && (
        <table className="mt-4 w-full text-sm">
          <thead><tr className="text-left text-xs text-gray-500"><th className="py-1 pr-2">PO #</th><th className="pr-2">Vendor</th><th className="pr-2">For</th><th className="pr-2">Due</th><th className="pr-2 text-right">Total</th><th className="pr-2 text-right">Billed</th><th className="pr-2">Status</th><th /></tr></thead>
          <tbody>{pos.map((po) => (
            <tr key={po.id} id={`po-${po.id}`} className={`border-t ${po.status === "cancelled" ? "text-gray-400" : ""}`}>
              <td className={`py-1.5 pr-2 font-semibold ${po.status === "cancelled" ? "line-through" : ""}`}>{po.poNumber}</td>
              <td className="pr-2">{po.vendor}</td>
              <td className="max-w-[240px] truncate pr-2 text-gray-600">{(po.lines || [])[0]?.description?.split("\n")[0] || ""}</td>
              <td className="pr-2 whitespace-nowrap">{day(po.expectedDate)}</td>
              <td className="pr-2 text-right">{usd(po.totalAmount)}</td>
              <td className="pr-2 text-right">{po.status === "received" ? usd(po.actualAmount ?? po.totalAmount) : ""}{po.vendorInvoiceNumber && <div className="text-[11px] text-gray-500">Inv {po.vendorInvoiceNumber}</div>}</td>
              <td className="pr-2">{pill(PO_STATUS, po.status)}</td>
              <td className="whitespace-nowrap text-right">
                <a href={`/print/purchase-order/${po.id}`} target="_blank" rel="noreferrer" className="mr-2 inline-flex items-center gap-1 text-xs text-brand-700 hover:underline"><Printer className="h-3.5 w-3.5" />Print</a>
                {canEdit && po.status === "ordered" && <>
                  <button type="button" onClick={() => { setF(null); setLi(null); setLinking(null); setReceiving({ id: po.id, poNumber: po.poNumber, actualAmount: po.totalAmount ? String(po.totalAmount) : "", vendorInvoiceNumber: "", receivedDate: new Date().toISOString().slice(0, 10) }); }} className="mr-2 inline-flex items-center gap-1 text-xs font-medium text-green-700 hover:underline"><PackageCheck className="h-3.5 w-3.5" />Receive</button>
                  <button type="button" onClick={() => open(po)} className="mr-2 inline-flex items-center gap-1 text-xs text-gray-600 hover:underline"><Pencil className="h-3.5 w-3.5" />Edit</button>
                  <button type="button" onClick={() => cancelPo(po)} className="text-xs text-gray-400 hover:text-red-600">Cancel</button>
                </>}
                {canEdit && po.status === "received" && <button type="button" onClick={() => confirm(`Put PO ${po.poNumber} back to Ordered? The billed amount is cleared.`) && call(`/api/purchase-orders/${po.id}`, "PATCH", { action: "reopen" })} className="text-xs text-gray-500 hover:underline">Reopen</button>}
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}

      {receiving && (
        <div className="mt-3 grid grid-cols-2 gap-3 rounded-md border border-green-200 bg-green-50 p-3 md:grid-cols-4">
          <div className="col-span-2 text-sm font-medium text-gray-800 md:col-span-4">Receive PO {receiving.poNumber}</div>
          <label className="block"><span className={lab}>Vendor billed</span><input aria-label="Amount the vendor billed" value={receiving.actualAmount} onChange={(e) => setReceiving({ ...receiving, actualAmount: e.target.value })} className={`mt-1 ${inp}`} inputMode="decimal" /></label>
          <label className="block"><span className={lab}>Vendor invoice #</span><input aria-label="Vendor invoice number" value={receiving.vendorInvoiceNumber} onChange={(e) => setReceiving({ ...receiving, vendorInvoiceNumber: e.target.value })} className={`mt-1 ${inp}`} /></label>
          <label className="block"><span className={lab}>Received</span><input aria-label="Date received" type="date" value={receiving.receivedDate} onChange={(e) => setReceiving({ ...receiving, receivedDate: e.target.value })} className={`mt-1 ${inp}`} /></label>
          <div className="flex items-end justify-end gap-2">
            <button type="button" onClick={() => setReceiving(null)} className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-700">Cancel</button>
            <button type="button" disabled={busy} onClick={async () => { if (await call(`/api/purchase-orders/${receiving.id}`, "PATCH", { action: "receive", actualAmount: receiving.actualAmount, vendorInvoiceNumber: receiving.vendorInvoiceNumber, receivedDate: receiving.receivedDate })) setReceiving(null); }} className="rounded-md bg-green-700 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-50">Received</button>
          </div>
        </div>
      )}

      {f && <PoForm f={f} set={set} pickVendor={pickVendor} lines={lines} setLine={setLine} addLine={() => setLines((ls) => [...ls, ...blankPaper(1)])} total={total} busy={busy} onSave={save} onClose={() => setF(null)}
        note={forLines.length > 0 ? <>This PO covers: <b>{items.filter((l) => forLines.includes(l.id)).map((l) => l.description).join(", ")}</b></> : null} />}
      <datalist id="po-vendors">{vendors.map((v) => <option key={v.vendor} value={v.vendor} />)}</datalist>
      {err && <div className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
    </div>
  );
}

// The PO form, shared by the job card and the Purchase Orders page (one form, one look).
export function PoForm({ f, set, pickVendor, lines, setLine, addLine, total, busy, onSave, onClose, note, extra }: {
  f: typeof EMPTY; set: (k: keyof typeof EMPTY, v: string) => void; pickVendor: (v: string) => void;
  lines: Line[]; setLine: (i: number, k: keyof Line, v: string) => void; addLine: () => void; total: number; busy: boolean;
  onSave: () => void; onClose: () => void; note?: React.ReactNode; extra?: React.ReactNode;
}) {
  return (
    <div className="mt-3 space-y-3 rounded-md border border-gray-200 bg-gray-50 p-3">
      {note && <div className="text-xs text-gray-600">{note}</div>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <label className="block"><span className={lab}>PO #</span><input aria-label="PO number" value={f.poNumber} onChange={(e) => set("poNumber", e.target.value)} className={`mt-1 ${inp} font-semibold`} inputMode="numeric" /><span className="mt-0.5 block text-[11px] text-gray-500">Same # as FileMaker</span></label>
        <label className="col-span-1 block md:col-span-2"><span className={lab}>Vendor</span><input aria-label="Vendor" list="po-vendors" value={f.vendor} onChange={(e) => pickVendor(e.target.value)} className={`mt-1 ${inp}`} placeholder="mybinding.com" /></label>
        <label className="block"><span className={lab}>Due</span><input aria-label="PO due date" type="date" value={f.expectedDate} onChange={(e) => set("expectedDate", e.target.value)} className={`mt-1 ${inp}`} /></label>
        {extra}
        <label className="block"><span className={lab}>Vendor No.</span><input value={f.vendorNumber} onChange={(e) => set("vendorNumber", e.target.value)} className={`mt-1 ${inp}`} /></label>
        <label className="block"><span className={lab}>Account #</span><input value={f.accountNumber} onChange={(e) => set("accountNumber", e.target.value)} className={`mt-1 ${inp}`} /></label>
        <label className="block"><span className={lab}>Phone</span><input value={f.vendorPhone} onChange={(e) => set("vendorPhone", e.target.value)} className={`mt-1 ${inp}`} /></label>
        <label className="block"><span className={lab}>Fax</span><input value={f.vendorFax} onChange={(e) => set("vendorFax", e.target.value)} className={`mt-1 ${inp}`} /></label>
        <label className="block"><span className={lab}>Cell #</span><input value={f.vendorCell} onChange={(e) => set("vendorCell", e.target.value)} className={`mt-1 ${inp}`} /></label>
        <label className="col-span-1 block md:col-span-3"><span className={lab}>Email</span><input value={f.vendorEmail} onChange={(e) => set("vendorEmail", e.target.value)} className={`mt-1 ${inp}`} /></label>
      </div>

      {lines[0]?.perM ? <PaperLines lines={lines} setLine={setLine} addLine={addLine} /> : <div>
        <div className="grid grid-cols-12 gap-2 text-xs font-medium text-gray-600"><span className="col-span-2">Qty</span><span className="col-span-6">Description</span><span className="col-span-2">Unit cost</span><span className="col-span-2">Amount</span></div>
        {lines.map((l, i) => (
          <div key={i} className="mt-1.5 grid grid-cols-12 gap-2">
            <input aria-label={`Line ${i + 1} quantity`} value={l.qty} onChange={(e) => setLine(i, "qty", e.target.value)} className={`col-span-2 ${inp}`} />
            <textarea aria-label={`Line ${i + 1} description`} value={l.description} onChange={(e) => setLine(i, "description", e.target.value)} rows={l.description.split(/\n/).length > 2 || i === 0 ? 3 : 1} className="col-span-6 w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm" placeholder={i === 0 ? "What we're buying, item #, sizes, instructions..." : ""} />
            <input aria-label={`Line ${i + 1} unit cost`} value={l.unitCost} onChange={(e) => setLine(i, "unitCost", e.target.value)} className={`col-span-2 ${inp}`} inputMode="decimal" placeholder="$0.00" />
            <input aria-label={`Line ${i + 1} amount`} value={l.amount} onChange={(e) => setLine(i, "amount", e.target.value)} className={`col-span-2 ${inp}`} inputMode="decimal" placeholder={autoAmt(l) !== null ? usd(autoAmt(l)) : ""} />
          </div>
        ))}
      </div>}

      <div className="grid gap-3 md:grid-cols-[1fr_180px]">
        <label className="block"><span className={lab}>Notes to vendor</span><textarea aria-label="Notes to vendor" value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={3} className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm" /></label>
        <div className="flex flex-col items-end justify-end"><span className="text-xs text-gray-500">Total</span><span className="text-2xl font-bold text-gray-900">{usd(total)}</span></div>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700"><X className="h-4 w-4" />Close</button>
        <button type="button" disabled={busy} onClick={onSave} className="rounded-md bg-brand-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">{busy ? "Saving..." : f.id ? "Save PO" : "Create PO"}</button>
      </div>
    </div>
  );
}

// Paper lines (Darrin 12/16/26): the inventory list's fields, priced per 1,000 sheets.
function PaperLines({ lines, setLine, addLine }: { lines: Line[]; setLine: (i: number, k: keyof Line, v: string) => void; addLine: () => void }) {
  const box = (i: number, k: keyof Line, name: string, ph = "", more = "") => (
    <td className="pr-1.5 pt-1.5"><input aria-label={`Paper line ${i + 1} ${name}`} value={String(lines[i][k] ?? "")} onChange={(e) => setLine(i, k, e.target.value)} className={`${inp} ${more}`} placeholder={i === 0 ? ph : ""} /></td>
  );
  const pick = (i: number, k: "kind" | "type", name: string, options: string[]) => (
    <td className="pr-1.5 pt-1.5"><select aria-label={`Paper line ${i + 1} ${name}`} value={lines[i][k] || ""} onChange={(e) => setLine(i, k, e.target.value)} className={`${inp} bg-white`}><option value="" />{options.map((o) => <option key={o} value={o}>{o}</option>)}</select></td>
  );
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[900px] table-fixed">
        <colgroup>{["9%", "9%", "25%", "13%", "11%", "9%", "9%", "7%", "8%"].map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
        <thead><tr className="text-left text-xs text-gray-600">{["Parent size", "Qty (sheets)", "Stock description", "Kind", "Txt/CV", "Price/M", "Total", "No. out", "Cut to"].map((h) => <th key={h} className="font-medium">{h}</th>)}</tr></thead>
        <tbody>{lines.map((l, i) => (
          <tr key={i}>
            {box(i, "size", "parent size", "19 x 13")}{box(i, "qty", "sheets", "200")}{box(i, "description", "stock description", "120lb Accent Op White")}
            {pick(i, "kind", "kind", PAPER_KINDS)}{pick(i, "type", "text or cover", PAPER_TYPES)}
            {box(i, "unitCost", "price per 1,000", "188.70")}
            <td className="pr-1.5 pt-1.5"><input aria-label={`Paper line ${i + 1} total`} value={l.amount} onChange={(e) => setLine(i, "amount", e.target.value)} className={inp} inputMode="decimal" placeholder={autoAmt(l) !== null ? usd(autoAmt(l)) : ""} /></td>
            {box(i, "out", "number out")}{box(i, "cut", "cut to size")}
          </tr>
        ))}</tbody>
      </table>
      <div className="mt-2 flex items-center gap-3 text-xs text-gray-500">
        {lines.length < PAPER_LINES && <button type="button" onClick={addLine} className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline"><Plus className="h-3.5 w-3.5" />Add another paper</button>}
        <span>Total = sheets x price per 1,000 / 1,000. Type the full number of sheets, e.g. 200.</span>
      </div>
    </div>
  );
}
