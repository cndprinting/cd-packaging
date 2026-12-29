"use client";

// CARTON SHIPPING ESTIMATE (Nitay 12/29/26). Drop in the E&M quote PDF and a delivery zip; get one
// high-side shipping number per quantity line. The rules and where the rates come from are in
// src/lib/carton-shipping.ts. Nothing here is saved, and nothing goes on the invoice.

import { useMemo, useState } from "react";
import { estimateCartonShipping, customerText, customerHtml, customerAmount, dollars, paperGsm, parseInches, pieceGrams, type CartonComponent } from "@/lib/carton-shipping";

type Row = { name: string; width: string; length: string; paper: string; gsm: string; glued: boolean };
const inp = "w-full rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-sm text-gray-900 focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600";
const lbl = "text-xs font-medium uppercase tracking-wide text-gray-500";
const th = "px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500";
const td = "px-3 py-2 text-sm text-gray-800";
const blank = (): Row => ({ name: "", width: "", length: "", paper: "", gsm: "", glued: false });
const inches = (n: number) => (n > 0 ? String(Math.round(n * 10000) / 10000) : "");

const toBase64 = (file: File) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(",")[1] || "");
  r.onerror = () => reject(r.error);
  r.readAsDataURL(file);
});

export default function CartonShippingPage() {
  const [rows, setRows] = useState<Row[]>([blank()]);
  const [qtyText, setQtyText] = useState("");
  const [zip, setZip] = useState("");
  const [liftgate, setLiftgate] = useState(false);
  const [residential, setResidential] = useState(false);
  const [reading, setReading] = useState(false);
  const [title, setTitle] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const components: CartonComponent[] = useMemo(() => rows.map((r) => ({
    name: r.name || "Carton", widthIn: parseInches(r.width), lengthIn: parseInches(r.length), paper: r.paper,
    gsm: Number(r.gsm) > 0 ? Number(r.gsm) : r.paper.trim() ? paperGsm(r.paper).gsm : 0, glued: r.glued,
  })), [rows]);
  const quantities = useMemo(() => qtyText.split(/[\s;]+|,(?!\d{3}\b)/).map((q) => Math.round(Number(q.replace(/[^0-9.]/g, "")))).filter((q) => q > 0), [qtyText]);
  const ready = components.some((c) => c.widthIn > 0 && c.lengthIn > 0 && c.gsm > 0) && quantities.length > 0;
  const result = useMemo(() => (ready && zip.length === 5 ? estimateCartonShipping(components, quantities, zip, { liftgate, residential }) : null), [ready, components, quantities, zip, liftgate, residential]);

  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function readFile(file: File | undefined) {
    if (!file) return;
    setError(""); setProblems([]); setReading(true);
    try {
      if (file.size > 4 * 1024 * 1024) throw new Error("That file is too big. Try a PDF under 4 MB.");
      const res = await fetch("/api/carton-shipping", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ base64: await toBase64(file), mediaType: file.type || "application/pdf" }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.read) throw new Error(d.error || "Could not read that quote. Type the sizes, paper and quantities in below.");
      const read = d.read;
      setRows(read.components.length ? read.components.map((c: any) => ({ name: c.name, width: inches(c.widthIn), length: inches(c.lengthIn), paper: c.paper, gsm: String(c.gsm), glued: !!c.glued })) : [blank()]);
      setQtyText(read.quantities.map((q: number) => q.toLocaleString("en-US")).join("; "));
      setTitle([read.customerName, read.estimateNumber ? `estimate ${read.estimateNumber}` : ""].filter(Boolean).join(", "));
      setProblems(read.problems || []);
    } catch (e: any) {
      setError(e?.message || "Could not read that quote.");
    } finally {
      setReading(false);
    }
  }

  async function copy() {
    if (!result || !result.ok) return;
    const text = customerText(result), html = customerHtml(result);
    try {
      if (typeof ClipboardItem !== "undefined") await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) })]);
      else await navigator.clipboard.writeText(text);
      setCopied(true); setTimeout(() => setCopied(false), 2000);
    } catch { setError("Could not copy. Select the table and copy it by hand."); }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      <div>
        <h1 className="text-xl font-semibold text-gray-900">Carton shipping estimate</h1>
        <p className="mt-1 text-sm text-gray-600">Add the quote PDF from estimating and the delivery zip. You get one shipping number for each quantity on the quote, set on the high side. Ships from St. Petersburg (33716). The final freight is still billed at actual.</p>
      </div>

      <section className="rounded-lg border border-gray-200 bg-white p-4">
        <div className="flex flex-wrap items-end gap-4">
          <label className="block">
            <span className={lbl}>Quote PDF</span>
            <input type="file" accept="application/pdf,image/png,image/jpeg" disabled={reading} onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ""; }} className="mt-1 block text-sm text-gray-700 file:mr-3 file:rounded-md file:border-0 file:bg-teal-700 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-white hover:file:bg-teal-800" />
          </label>
          <label className="block w-32">
            <span className={lbl}>Delivery zip</span>
            <input className={`${inp} mt-1`} inputMode="numeric" maxLength={5} placeholder="10001" value={zip} onChange={(e) => setZip(e.target.value.replace(/\D/g, ""))} />
          </label>
          <label className="flex items-center gap-2 pb-2 text-sm text-gray-700"><input type="checkbox" checked={liftgate} onChange={(e) => setLiftgate(e.target.checked)} />Liftgate</label>
          <label className="flex items-center gap-2 pb-2 text-sm text-gray-700"><input type="checkbox" checked={residential} onChange={(e) => setResidential(e.target.checked)} />Residential</label>
        </div>
        {reading && <p className="mt-3 text-sm text-gray-600">Reading the quote. This takes about 20 seconds.</p>}
        {error && <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        {title && !reading && <p className="mt-3 text-sm text-gray-700">Read from the quote: <span className="font-medium text-gray-900">{title}</span>. Check the lines below against the PDF.</p>}
        {problems.map((p) => <p key={p} className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{p}</p>)}
      </section>

      <section className="rounded-lg border border-gray-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-gray-900">What is on the quote</h2>
        <p className="mt-1 text-xs text-gray-500">Final trim size is the flat blank, in inches (13 9/16 or 13.5625 both work). One set is one of each line. Tick Glued for DC/GL/Fold.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px]">
            <thead><tr className="border-b border-gray-200"><th className={th}>Component</th><th className={th}>Width in</th><th className={th}>Length in</th><th className={th}>Paper</th><th className={th}>gsm</th><th className={th}>Glued</th><th className={th}>Grams each</th><th className={th}></th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-b border-gray-100">
                  <td className="px-1 py-1.5"><input className={inp} placeholder="Carton" value={r.name} onChange={(e) => set(i, { name: e.target.value })} /></td>
                  <td className="w-28 px-1 py-1.5"><input className={inp} placeholder="13 9/16" value={r.width} onChange={(e) => set(i, { width: e.target.value })} /></td>
                  <td className="w-28 px-1 py-1.5"><input className={inp} placeholder="12 7/16" value={r.length} onChange={(e) => set(i, { length: e.target.value })} /></td>
                  <td className="px-1 py-1.5"><input className={inp} placeholder="18pt C1S" value={r.paper} onChange={(e) => set(i, { paper: e.target.value, gsm: e.target.value.trim() ? String(paperGsm(e.target.value).gsm) : "" })} /></td>
                  <td className="w-20 px-1 py-1.5"><input className={inp} inputMode="numeric" value={r.gsm} onChange={(e) => set(i, { gsm: e.target.value.replace(/[^0-9.]/g, "") })} /></td>
                  <td className="px-3 py-1.5"><input type="checkbox" aria-label="Glued" checked={r.glued} onChange={(e) => set(i, { glued: e.target.checked })} /></td>
                  <td className={`${td} tabular-nums`}>{pieceGrams(components[i]) > 0 ? pieceGrams(components[i]).toFixed(1) : ""}</td>
                  <td className="px-1 py-1.5 text-right">{rows.length > 1 && <button type="button" className="text-xs text-gray-500 hover:text-red-700" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>Remove</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-4">
          <button type="button" className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50" onClick={() => setRows((rs) => [...rs, blank()])}>Add a component</button>
          <label className="block min-w-[280px] flex-1">
            <span className={lbl}>Quantities on the quote</span>
            <input className={`${inp} mt-1`} placeholder="1,000; 5,000; 10,000" value={qtyText} onChange={(e) => setQtyText(e.target.value)} />
          </label>
        </div>
      </section>

      <section className="rounded-lg border border-gray-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-gray-900">Shipping estimate</h2>
        {!ready ? <p className="mt-2 text-sm text-gray-500">Add the quote PDF, or type a size, paper and quantity above.</p>
          : zip.length < 5 ? <p className="mt-2 text-sm text-gray-500">Type the delivery zip.</p>
          : !result ? null
          : !result.ok ? <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{result.reason}</p>
          : (<>
            <p className="mt-1 text-xs text-gray-500">For you only. One set weighs about {result.setGrams.toFixed(0)} g. The carrier figure is the rate before our cushion.</p>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[720px]">
                <thead><tr className="border-b border-gray-200"><th className={th}>Quantity</th><th className={th}>Ship weight</th><th className={th}>Packages</th><th className={th}>How it ships</th><th className={th}>Carrier figure</th><th className={th}>Cushion</th><th className={th}>Estimated shipping</th></tr></thead>
                <tbody>
                  {result.rows.map((r) => (
                    <tr key={r.quantity} className="border-b border-gray-100">
                      <td className={`${td} tabular-nums`}>{r.quantity.toLocaleString("en-US")}</td>
                      <td className={`${td} tabular-nums`}>{r.shipLb.toLocaleString("en-US")} lb</td>
                      <td className={td}>{r.packages}</td>
                      <td className={td}>{r.mode === "parcel" ? "UPS Ground, list rate" : r.mode === "ltl" ? `LTL pallet freight, class ${r.freightClass}` : "Truckload"}</td>
                      <td className={`${td} tabular-nums`}>{r.mode === "truckload" ? "" : dollars(r.carrier + r.extras)}</td>
                      <td className={`${td} tabular-nums`}>{r.mode === "truckload" ? "" : dollars(r.markup)}</td>
                      <td className={`${td} font-semibold text-gray-900`}>{customerAmount(r)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {result.rows.some((r) => r.mode === "ltl") && <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">The pallet freight figure is a planning number, not a carrier quote. Get a real freight quote from Shayla before the order is confirmed.</p>}
            {result.local && <p className="mt-2 text-sm text-gray-600">That zip is in our local area. Ask Shayla about our truck or a pickup.</p>}

            <div className="mt-5 flex items-center justify-between">
              <p className={lbl}>To paste to the customer</p>
              <button type="button" onClick={copy} className="rounded-md bg-teal-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-800">{copied ? "Copied" : "Copy table"}</button>
            </div>
            <div className="mt-2 rounded-md bg-gray-50 p-3">
              <p className="text-sm text-gray-900">{result.header}</p>
              <table className="mt-2">
                <thead><tr><th className={th}>Quantity</th><th className={th}>Ship weight</th><th className={th}>Packages</th><th className={th}>Estimated shipping</th></tr></thead>
                <tbody>
                  {result.rows.map((r) => (
                    <tr key={r.quantity} className="border-t border-gray-200">
                      <td className={`${td} tabular-nums`}>{r.quantity.toLocaleString("en-US")}</td>
                      <td className={`${td} tabular-nums`}>{r.shipLb.toLocaleString("en-US")} lb</td>
                      <td className={td}>{r.packages}</td>
                      <td className={td}>{customerAmount(r)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-sm text-gray-700">{result.note}</p>
            </div>
          </>)}
      </section>
    </div>
  );
}
