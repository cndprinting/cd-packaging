"use client";

// Previous Jobs (Carrie 12/3/26): FileMaker's Find screen. Fill any boxes, press Find.
// Every filled box must match; words inside a box can be in any order. Searches every
// job in Godzilla, the 2026 FileMaker jobs included.
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

type Hit = { id: string; jobNumber: string; name: string; quantity: number; entered: string; due: string; companyId: string; company: string; csr: string; rep: string; status: string; isTest: boolean };
type Help = { box: string; label: string; text: string; customers?: string[] };
type Box ={ k: string; label: string; wide?: boolean; area?: boolean; hint?: string };

// Grouped in the order of the FileMaker screen.
// Customer + Job Title get their own top row (Carrie 12/8/26: on her screen Customer was
// cut off at the right edge, so she typed the customer into the address box).
const GROUPS: { title: string; boxes: Box[] }[] = [
  { title: "Customer and job title", boxes: [
    { k: "customer", label: "Customer" }, { k: "title", label: "Job Title" },
  ] },
  { title: "Job", boxes: [
    { k: "jobNumber", label: "Job #" }, { k: "customerPO", label: "Customer P.O." }, { k: "estimate", label: "Estimate No." },
    { k: "contact", label: "Contact" }, { k: "address", label: "Customer address / city / zip", wide: true },
    { k: "csr", label: "CSR" }, { k: "salesperson", label: "Salesperson" },
    { k: "vendor", label: "Vendor" }, { k: "vendorDesc", label: "Vendor description", wide: true },
  ] },
  { title: "Specs", boxes: [
    { k: "sheetSize", label: "Sheet Size" }, { k: "inkColors", label: "Ink Colors" }, { k: "width", label: "Width", hint: "8.5 or 8 1/2" },
    { k: "length", label: "Length" }, { k: "pages", label: "No. Pages" }, { k: "formSheet", label: "Form 1 Sheet Size" },
    { k: "numberUp", label: "Form 1 No. Up" }, { k: "qty", label: "QTY" }, { k: "die", label: "DIE#" },
    { k: "press", label: "Press" }, { k: "item", label: "Item description (A, B, C, D)", wide: true },
    { k: "deliveryTo", label: "Delivery To", wide: true },
  ] },
  { title: "Paper", boxes: [{ k: "paper", label: "Paper", wide: true }, { k: "parentSize", label: "Parent size" }] },
  { title: "Bindery", boxes: [
    { k: "drill", label: "Drill notes" }, { k: "stitching", label: "Stitching" }, { k: "folding", label: "Folding notes" },
    { k: "inserting", label: "Inserting" }, { k: "otherNotes", label: "Other notes", wide: true },
  ] },
  { title: "Instructions", boxes: [
    { k: "prepress", label: "Pre-Press Instructions", area: true }, { k: "shipTo", label: "Ship To Instructions", area: true },
    { k: "bindery", label: "Bindery Instructions", area: true }, { k: "pressInstr", label: "PRESS Instructions", area: true },
  ] },
];

const KEY = "gz-jobs-find";
const day = (d: string) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "2-digit" }) : "");
const inCls = "w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500";

export default function PreviousJobsPage() {
  const [f, setF] = useState<Record<string, string>>({});
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [help, setHelp] = useState<Help[]>([]);

  // Coming back from a job keeps the search and the results.
  useEffect(() => {
    // From the Jobs page "Cancelled" link: list every cancelled (archived) ticket.
    if (new URLSearchParams(window.location.search).get("cancelled") === "1") { const c = { cancelled: "1" }; setF(c); find(undefined, c); return; }
    try { const s = JSON.parse(sessionStorage.getItem(KEY) || "null"); if (s) { setF(s.f || {}); setHits(s.hits || null); setTotal(s.total || 0); setHelp(s.help || []); } } catch { /* fresh */ }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const find = async (e?: React.FormEvent, given?: Record<string, string>) => {
    e?.preventDefault();
    const q = given || f;
    setErr(""); setBusy(true);
    try {
      const r = await fetch("/api/jobs/find", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(q) });
      const d = await r.json();
      if (!r.ok) { setErr(d.error || "Search failed"); setHits(null); return; }
      setHits(d.jobs); setTotal(d.total); setHelp(d.help || []);
      sessionStorage.setItem(KEY, JSON.stringify({ f: q, hits: d.jobs, total: d.total, help: d.help || [] }));
    } catch { setErr("Search failed. Check your connection and try again."); } finally { setBusy(false); }
  };
  const clear = () => { setF({}); setHits(null); setTotal(0); setHelp([]); setErr(""); sessionStorage.removeItem(KEY); };
  // "Did you mean": put the customer in the Customer box (out of the address box) and search again.
  const pickCustomer = (box: string, name: string) => {
    const q: Record<string, string> = { ...f, customer: name };
    if (box === "address") delete q.address;
    setF(q); find(undefined, q);
  };
  const filled = Object.values(f).some((v) => v.trim());

  return (
    <div className="space-y-5">
      <div>
        <Link href="/dashboard/jobs" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:underline"><ArrowLeft className="h-4 w-4" /> Jobs</Link>
        <h1 className="mt-1 text-2xl font-bold text-gray-900">Previous Jobs</h1>
        <p className="mt-1 text-sm text-gray-500">Every job in Godzilla, the 2026 FileMaker jobs included. Fill in any boxes and press Find. Every box you fill has to match; part of a word is enough.</p>
      </div>

      <form onSubmit={find}>
        <Card>
          <CardContent className="space-y-5 p-5">
            {GROUPS.map((g) => (
              <fieldset key={g.title}>
                <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{g.title}</legend>
                <div className={`grid gap-3 ${g.title === "Instructions" || g.title === "Customer and job title" ? "md:grid-cols-2" : "grid-cols-2 md:grid-cols-4 lg:grid-cols-6"}`}>
                  {g.boxes.map((b) => (
                    <label key={b.k} className={`block ${b.wide ? "col-span-2" : ""}`}>
                      <span className={`mb-1 block font-medium text-gray-700 ${g.title === "Customer and job title" ? "text-sm" : "text-xs"}`}>{b.label}</span>
                      {b.area
                        ? <textarea rows={2} className={inCls} value={f[b.k] || ""} onChange={(e) => setF({ ...f, [b.k]: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); find(); } }} />
                        : <input className={`${inCls} ${g.title === "Customer and job title" ? "py-2 text-base" : ""}`} autoFocus={b.k === "customer"} value={f[b.k] || ""} placeholder={b.hint} onChange={(e) => setF({ ...f, [b.k]: e.target.value })} />}
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
            <div className="flex items-center gap-3 border-t pt-4">
              <Button type="submit" disabled={busy || !filled} className="gap-2">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Find</Button>
              <Button type="button" variant="outline" onClick={clear}>Clear</Button>
              <label className="flex items-center gap-1.5 text-sm text-gray-700"><input type="checkbox" checked={f.cancelled === "1"} onChange={(e) => setF((p) => ({ ...p, cancelled: e.target.checked ? "1" : "" }))} />Cancelled tickets only</label>
              {err && <span className="text-sm text-red-600">{err}</span>}
            </div>
          </CardContent>
        </Card>
      </form>

      {hits && (
        <Card>
          <CardContent className="p-0">
            <p className="border-b px-4 py-3 text-sm text-gray-600">
              {total === 0 ? "No jobs match. Try fewer boxes or part of a word." : `${total.toLocaleString()} job${total === 1 ? "" : "s"} found${total > hits.length ? `, newest ${hits.length} shown. Add a box to narrow it down.` : "."}`}
            </p>
            {total === 0 && help.length > 0 && (
              <div className="space-y-3 border-b bg-amber-50 px-4 py-3 text-sm text-gray-800">
                {help.map((h) => (
                  <div key={h.box}>
                    <p>No job has <b>&ldquo;{h.text}&rdquo;</b> in <b>{h.label}</b>.{h.box === "address" && h.customers?.length ? " That looks like a customer name. Customer names go in the Customer box at the top." : ""}</p>
                    {h.customers && h.customers.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <span className="text-gray-600">Did you mean:</span>
                        {h.customers.map((name) => (
                          <button key={name} type="button" onClick={() => pickCustomer(h.box, name)} className="rounded-md border border-brand-300 bg-white px-2.5 py-1 font-medium text-brand-700 hover:bg-brand-50">{name}</button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            {hits.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
                    <tr>{["Job #", "Entered", "Customer", "Job title", "Qty", "Due", "CSR", "Salesperson", "Status"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {hits.map((j) => (
                      <tr key={j.id} className="border-t hover:bg-gray-50">
                        <td className="px-3 py-2"><Link href={`/dashboard/jobs/${j.id}/print`} title="Open the full ticket" className="font-mono text-xs font-medium text-brand-700 hover:underline">{j.jobNumber}</Link>{j.isTest && <span className="ml-1 rounded bg-yellow-300 px-1 text-[10px] font-bold text-yellow-900">TEST</span>}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{day(j.entered)}</td>
                        <td className="min-w-[10rem] px-3 py-2">{j.companyId ? <Link href={`/dashboard/customers/${j.companyId}`} className="hover:underline">{j.company}</Link> : j.company}</td>
                        <td className="min-w-[16rem] px-3 py-2"><Link href={`/dashboard/jobs/${j.id}/print`} title="Open the full ticket" className="hover:underline">{j.name}</Link></td>
                        <td className="px-3 py-2 text-right">{j.quantity ? j.quantity.toLocaleString() : ""}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{day(j.due)}</td>
                        <td className="px-3 py-2">{j.csr}</td>
                        <td className="px-3 py-2">{j.rep}</td>
                        <td className="px-3 py-2">{j.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
