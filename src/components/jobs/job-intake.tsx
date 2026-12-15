"use client";

// One form for both ends of Carrie's step 3-4 (Benjy 11/17):
//  mode "handoff": a salesperson sends a won job to Customer Service. It can't
//                  be sent until her checklist is complete.
//  mode "job":     a CSR enters the job (fresh, or from a sales handoff).
// Either way it can start from Mary's estimate: AI reads it and fills the form.
import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, X, CheckCircle2, Circle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ARTWORK, CustomerPicker, EstimateReader, PROOF, TERMS, areaCls, inputCls, type Cust, type EstimateRead, type Rep } from "./shared";

export type IntakePrefill = Partial<{
  handoffId: string; leadId: string; companyId: string; customerName: string; customerEmail: string; customerContact: string; customerAddress: string;
  newCustomer: boolean; billingContact: string; billingEmail: string; billingPhone: string; billingAddress: string; taxExempt: boolean;
  estimateNumber: string; estimateFileName: string; jobName: string; specs: string; quantity: string; quotedPrice: string; productType: string;
  customerPO: string; dueDate: string; salesRepId: string; artworkStatus: string; artworkNotes: string; paymentTerms: string;
  deliveryAddress: string; shippingNotes: string; specialNotes: string; jobNumber: string; digital: boolean; pressCheck?: boolean;
}>;

const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);

export function JobIntake({ mode, prefill = {}, onClose, onDone }: { mode: "handoff" | "job"; prefill?: IntakePrefill; onClose: () => void; onDone: (msg: string) => void }) {
  const [f, setF] = useState({
    companyId: prefill.companyId || "", customerName: prefill.customerName || "", newCustomer: !!prefill.newCustomer,
    billingContact: prefill.billingContact || prefill.customerContact || "", billingEmail: prefill.billingEmail || prefill.customerEmail || "", billingPhone: prefill.billingPhone || "", billingAddress: prefill.billingAddress || "", taxExempt: !!prefill.taxExempt,
    estimateNumber: prefill.estimateNumber || "", estimateFileName: prefill.estimateFileName || "", jobName: prefill.jobName || "", specs: prefill.specs || "",
    quantity: prefill.quantity || "", quotedPrice: prefill.quotedPrice || "", productType: prefill.productType || "FOLDING_CARTON", customerPO: prefill.customerPO || "",
    dueDate: prefill.dueDate || "", salesRepId: prefill.salesRepId || "", artworkStatus: prefill.artworkStatus || "", artworkNotes: prefill.artworkNotes || "",
    paymentTerms: prefill.paymentTerms || "", saveTerms: false, deliveryAddress: prefill.deliveryAddress || "", shippingNotes: prefill.shippingNotes || "", specialNotes: prefill.specialNotes || "",
    jobNumber: prefill.jobNumber || "", digital: false, pressCheck: false, priority: "NORMAL", estimatedHours: "", hardProof: "internal", saveProof: false, // Kelsey 11/20: hard proofs are checked internally unless the customer wants to see them
  });
  // Kelsey 12/15/26: "Deliver to" starts blank (many jobs go to the customer's own customer).
  // The address on file is one click away instead of filled in.
  const [custAddress, setCustAddress] = useState(prefill.customerAddress || "");
  const [proofOnFile, setProofOnFile] = useState<string | null>(null);
  const [reps, setReps] = useState<Rep[]>([]);
  const [read, setRead] = useState<EstimateRead | null>(null);
  const [matches, setMatches] = useState<Cust[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // The customer's terms on file (Benjy 11/18): they fill in the job; sales can't change them.
  const [onFile, setOnFile] = useState<{ terms: string | null; by: string | null; at: string | null } | null>(null);
  const set = (k: keyof typeof f, v: unknown) => setF((p) => ({ ...p, [k]: v }));
  // Carrie 12/3/26: she lost a nearly finished job three times when the form closed. What is
  // typed is now kept on this computer until the job is entered, and comes back when the
  // form is opened again. Clicking outside the form no longer closes it.
  const draftKey = `gz-job-draft:${mode}:${prefill.handoffId || prefill.leadId || "new"}`;
  const [restored, setRestored] = useState<string | null>(null);
  const loadedDraft = useRef(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftKey);
      if (raw) { const d = JSON.parse(raw); if (d?.f && (d.f.jobName || d.f.customerName || d.f.specs)) { setF((p) => ({ ...p, ...d.f })); setRestored(d.at || ""); if (d.f.companyId && d.f.customerName) lookUpOnFile(d.f.companyId, d.f.customerName, false); } }
    } catch {}
    loadedDraft.current = true;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!loadedDraft.current) return;
    if (!(f.jobName || f.customerName || f.specs || f.quantity)) return;
    try { localStorage.setItem(draftKey, JSON.stringify({ f, at: new Date().toISOString() })); } catch {}
  }, [f, draftKey]);
  const clearDraft = () => { try { localStorage.removeItem(draftKey); } catch {} };
  const startOver = () => { clearDraft(); setRestored(null); onClose(); };
  // Reps for the dropdown, even when the customer is already filled in.
  useEffect(() => { fetch("/api/payments/customers?q=%23%23none%23%23").then((r) => r.json()).then((d) => { if (d.reps) setReps(d.reps); }).catch(() => {}); }, []);

  const pickCustomer = (c: Cust) => { setOnFile({ terms: c.terms || null, by: c.termsBy || null, at: c.termsAt || null }); setProofOnFile(c.proof || null); setF((p) => ({ ...p, paymentTerms: c.terms || p.paymentTerms, saveTerms: false, hardProof: c.proof || p.hardProof, saveProof: false, companyId: c.id, customerName: c.name, newCustomer: false, billingEmail: p.billingEmail || c.email || "", billingContact: p.billingContact || c.contact || "" })); setCustAddress(c.address || ""); };
  // Customer already set (a handoff, or a draft picked up again): look up what's on file.
  // A draft keeps the terms typed in it; without this lookup it looked like nothing was on
  // file and the customer's terms were overwritten (Bernie's, 12/15/26).
  const lookUpOnFile = (companyId: string, customerName: string, fill: boolean) => {
    fetch(`/api/payments/customers?q=${encodeURIComponent(customerName)}`).then((r) => r.json()).then((d) => {
      const c = (d.customers || []).find((x: Cust) => x.id === companyId);
      if (c) { if (c.address) setCustAddress(c.address); setOnFile({ terms: c.terms || null, by: c.termsBy || null, at: c.termsAt || null }); setProofOnFile(c.proof || null); if (fill && mode === "job") setF((p) => ({ ...p, paymentTerms: c.terms || p.paymentTerms, hardProof: c.proof || p.hardProof })); }
    }).catch(() => {});
  };
  useEffect(() => {
    if (prefill.companyId && prefill.customerName) lookUpOnFile(prefill.companyId, prefill.customerName, true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // An approved prototype for this customer carries its structure onto the job (Benjy 11/18).
  const [protos, setProtos] = useState<any[]>([]);
  const [prototypeId, setPrototypeId] = useState<string | null>(null);
  useEffect(() => {
    const qs = [f.companyId && `companyId=${encodeURIComponent(f.companyId)}`, prefill.leadId && `leadId=${encodeURIComponent(prefill.leadId)}`].filter(Boolean) as string[];
    if (!qs.length) { setProtos([]); return; }
    Promise.all(qs.map((q) => fetch(`/api/prototypes?${q}&status=approved`).then((r) => r.json()).catch(() => ({})))).then((rs) => {
      const seen = new Set<string>(); const list: any[] = [];
      for (const r of rs) for (const p of r.prototypes || []) if (!seen.has(p.id) && !p.jobId) { seen.add(p.id); list.push(p); }
      setProtos(list);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.companyId]);
  const applyProto = (p: any) => {
    setPrototypeId(p.id);
    const sz = [p.style && p.style !== "OTHER" ? p.style : null, p.length && p.width ? `${p.length} x ${p.width}${p.depth ? ` x ${p.depth}` : ""} in (inside)` : null].filter(Boolean).join(" ");
    const line = `Approved prototype ${p.number} (round ${p.round})${sz ? `: ${sz}` : ""}${p.stock ? `, ${p.stock}` : ""}${p.dieNumber ? `, die ${p.dieNumber}` : ""}${p.makerNotes ? `. ${p.makerNotes}` : ""}`;
    setF((x) => ({ ...x, specs: x.specs ? `${x.specs}
${line}` : line }));
  };
  const termsLabel = (k: string | null | undefined) => TERMS.find(([x]) => x === k)?.[1] || "";
  const termsDiffer = !!onFile?.terms && !!f.paymentTerms && f.paymentTerms !== onFile.terms;

  const onRead = (r: EstimateRead, m: Cust[], fileName: string) => {
    setRead(r); setMatches(m);
    const tier = r.quantities.length === 1 ? r.quantities[0] : null;
    const specs = [r.specs, r.dieNumber ? `Die ${r.dieNumber}` : null, r.notes ? `Estimate notes: ${r.notes}` : null].filter(Boolean).join("\n");
    const rep = r.salesRep ? reps.find((x) => x.name.toLowerCase().includes(r.salesRep!.toLowerCase().split(/\s+/)[0])) : null;
    setF((p) => ({
      ...p, estimateFileName: fileName, estimateNumber: r.estimateNumber || p.estimateNumber, jobName: r.jobName || p.jobName, specs: specs || p.specs,
      productType: r.productType || p.productType, quantity: tier ? String(tier.quantity) : p.quantity, quotedPrice: tier?.price ? String(tier.price) : p.quotedPrice,
      salesRepId: p.salesRepId || rep?.id || "", billingContact: p.billingContact || r.contactName || "",
    }));
    if (!f.companyId && m.length === 1) pickCustomer(m[0]);
    else if (!f.companyId && m.length === 0 && r.customerName) setF((p) => ({ ...p, customerName: r.customerName || "", newCustomer: true }));
  };

  // Carrie's checklist, live.
  const checks = useMemo(() => {
    const email = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(f.billingEmail.trim());
    const list: [string, boolean][] = [
      ["Customer", !!f.companyId || (f.newCustomer && !!f.customerName.trim())],
      // Only a sales handoff needs the estimate and price. A CSR can enter the job first and
      // add them on the ticket later (Kelsey 12/15/26: rush jobs, storefronts).
      ...(mode === "handoff" ? [
        ["Accepted estimate", !!f.estimateNumber.trim() || !!f.estimateFileName],
        ["Job name, quantity and price", !!f.jobName.trim() && Number(f.quantity) > 0 && Number(f.quotedPrice) > 0],
      ] as [string, boolean][] : [["Job name and quantity", !!f.jobName.trim() && Number(f.quantity) > 0] as [string, boolean]]),
      ["Artwork status", !!f.artworkStatus],
      // Proof type is no longer required (12/4/26): the CSR works proofs with Mike directly.
      ...(mode === "job" ? [["Payment terms", !!f.paymentTerms] as [string, boolean]] : []),
      ["Delivery address", !!f.deliveryAddress.trim()],
    ];
    if (f.newCustomer) list.push(["New customer billing info", !!f.billingContact.trim() && email && !!f.billingAddress.trim()]);
    return list;
  }, [f]);
  const ready = mode === "handoff" ? checks.every(([, ok]) => ok) : (!!f.companyId || (f.newCustomer && !!f.customerName.trim())) && !!f.jobName.trim() && Number(f.quantity) > 0;

  const submit = async () => {
    setBusy(true); setErr(null);
    try {
      let r: Response;
      if (mode === "handoff") {
        r = await fetch("/api/handoffs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...f, leadId: prefill.leadId || null, estimateRead: read }) });
      } else {
        const notes = [f.artworkNotes && `Artwork: ${f.artworkNotes}`, f.specialNotes && `Special instructions: ${f.specialNotes}`].filter(Boolean).join("\n");
        r = await fetch("/api/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
          name: f.jobName, description: f.jobName, estimateSpecs: f.specs, quantity: f.quantity, dueDate: f.dueDate || null, priority: f.priority, productType: f.productType,
          estimatedHours: f.estimatedHours || null, jobNumber: f.jobNumber || null, digital: f.digital, pressCheck: !!f.pressCheck, estimateNumber: f.estimateNumber, estimateRead: read || null, customerPO: f.customerPO,
          quotedPrice: f.quotedPrice, salesRepId: f.salesRepId || null, paymentTerms: f.paymentTerms || null, saveTerms: f.saveTerms, artworkStatus: f.artworkStatus || null,
          hardProof: f.hardProof || null, saveProof: f.saveProof || f.newCustomer || (!!onFile && !proofOnFile),
          deliveryTo: [f.deliveryAddress, f.shippingNotes && `Shipping: ${f.shippingNotes}`].filter(Boolean).join("\n"), generalNotes: notes,
          contactName: f.billingContact, taxExempt: f.taxExempt, billingEmail: f.billingEmail, handoffId: prefill.handoffId || null, prototypeId,
          companyId: f.newCustomer ? null : f.companyId, newCustomer: f.newCustomer ? { name: f.customerName, contact: f.billingContact, email: f.billingEmail, phone: f.billingPhone, address: f.billingAddress } : null,
        }) });
      }
      const d = await r.json();
      if (!r.ok) { setErr(d.error || "Could not save"); return; }
      clearDraft();
      onDone(mode === "handoff" ? `Sent to Customer Service: ${f.customerName}, ${f.jobName}` : `Job ${d.job.jobNumber} entered for ${d.job.companyName}.${d.depositInvoice ? ` Deposit invoice ${d.depositInvoice} drafted for accounting.` : ""}`);
    } catch { setErr("Could not save"); }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
      <div className="max-h-[94vh] w-full max-w-3xl overflow-y-auto rounded-lg bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-gray-900">{mode === "handoff" ? "Send a won job to Customer Service" : prefill.handoffId ? "Enter job from sales handoff" : "New job"}</h2>
          <button onClick={onClose} aria-label="Close (what you typed is kept)" title="Close. What you typed is kept."><X className="h-4 w-4 text-gray-400" /></button>
        </div>
        {restored !== null && <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-900"><span>Picked up where you left off{restored ? ` (saved ${new Date(restored).toLocaleString("en-US", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" })})` : ""}.</span><button type="button" onClick={startOver} className="font-medium underline">Throw it away and start over</button></div>}

        <div className="mt-3"><EstimateReader onRead={onRead} /></div>
        {read && read.quantities.length > 1 && (
          <div className="mt-2 rounded-md bg-amber-50 p-2 text-sm">
            <div className="text-gray-700">The estimate has {read.quantities.length} quantities. Which one did the customer accept?</div>
            <div className="mt-1 flex flex-wrap gap-2">{read.quantities.map((q, i) => (
              <button key={i} type="button" onClick={() => setF((p) => ({ ...p, quantity: String(q.quantity), quotedPrice: q.price ? String(q.price) : p.quotedPrice }))} className={`rounded-full border px-2.5 py-1 text-xs ${String(q.quantity) === f.quantity ? "border-brand-600 bg-white text-brand-700" : "border-gray-300 bg-white text-gray-700"}`}>{q.quantity.toLocaleString()}{q.price ? ` · ${money(q.price)}` : ""}</button>
            ))}</div>
          </div>
        )}

        <div className="mt-4 grid gap-4 text-sm md:grid-cols-[1fr_220px]">
          <div className="space-y-3">
            {/* Customer */}
            <div>
              <div className="text-gray-600">Customer</div>
              {f.companyId ? (
                <div className="mt-1 flex items-center justify-between rounded-md bg-gray-50 px-3 py-2"><span className="font-medium">{f.customerName}</span><button type="button" onClick={() => set("companyId", "")} className="text-xs text-brand-600 hover:underline">Change</button></div>
              ) : f.newCustomer ? (
                <div className="mt-1 space-y-2 rounded-md border border-gray-200 p-3">
                  <div className="flex items-center justify-between"><span className="text-xs font-medium uppercase text-gray-500">New customer setup</span><button type="button" onClick={() => set("newCustomer", false)} className="text-xs text-brand-600 hover:underline">Pick existing instead</button></div>
                  <Input value={f.customerName} onChange={(e) => set("customerName", e.target.value)} placeholder="Company name" />
                  <div className="grid grid-cols-2 gap-2">
                    <Input value={f.billingContact} onChange={(e) => set("billingContact", e.target.value)} placeholder="Billing contact" />
                    <Input value={f.billingEmail} onChange={(e) => set("billingEmail", e.target.value)} placeholder="Billing email" />
                    <Input value={f.billingPhone} onChange={(e) => set("billingPhone", e.target.value)} placeholder="Phone" />
                    <label className="flex items-center gap-2 text-xs text-gray-600"><input type="checkbox" checked={f.taxExempt} onChange={(e) => set("taxExempt", e.target.checked)} />Tax exempt (resale cert)</label>
                  </div>
                  <textarea value={f.billingAddress} onChange={(e) => set("billingAddress", e.target.value)} rows={2} className={areaCls} placeholder={"Billing address\nCity, ST 12345"} />
                </div>
              ) : (
                <div className="mt-1">
                  {matches.length > 1 && <div className="mb-2 flex flex-wrap gap-1 text-xs">Looks like: {matches.map((m) => <button key={m.id} type="button" onClick={() => pickCustomer(m)} className="rounded-full border border-brand-300 px-2 py-0.5 text-brand-700 hover:bg-brand-50">{m.name}</button>)}</div>}
                  <CustomerPicker onPick={pickCustomer} onReps={setReps} initialQuery={read?.customerName?.split(/\s+/)[0] || ""} />
                  <button type="button" onClick={() => set("newCustomer", true)} className="mt-1 text-xs text-brand-600 hover:underline">New customer? Set them up here</button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="col-span-2 block"><span className="text-gray-600">Job name</span><Input value={f.jobName} onChange={(e) => set("jobName", e.target.value)} placeholder="e.g. Chunks o Fruti 6-pack carton" /></label>
              <label className="block"><span className="text-gray-600">Mary's estimate #{mode === "job" && <span className="text-gray-400"> (optional)</span>}</span><Input value={f.estimateNumber} onChange={(e) => set("estimateNumber", e.target.value)} autoComplete="off" /></label>
              <label className="block"><span className="text-gray-600">Customer PO #</span><Input value={f.customerPO} onChange={(e) => set("customerPO", e.target.value)} autoComplete="off" /></label>
              <label className="block"><span className="text-gray-600">Quantity</span><Input value={f.quantity} onChange={(e) => set("quantity", e.target.value)} inputMode="numeric" /></label>
              <label className="block"><span className="text-gray-600">Accepted price (total){mode === "job" && <span className="text-gray-400"> (optional)</span>}</span><Input value={f.quotedPrice} onChange={(e) => set("quotedPrice", e.target.value)} inputMode="decimal" placeholder="0.00" /></label>
              <label className="block"><span className="text-gray-600">Product</span><select value={f.productType} onChange={(e) => set("productType", e.target.value)} className={inputCls}><option value="FOLDING_CARTON">Folding carton</option><option value="COMMERCIAL_PRINT">Commercial print</option><option value="FLEXIBLE_PACKAGING">Flexible packaging and labels</option></select></label>
              <label className="block"><span className="text-gray-600">Due date</span><Input type="date" value={f.dueDate} onChange={(e) => set("dueDate", e.target.value)} /></label>
              {protos.length > 0 && (
                <div className="col-span-2 rounded-md border border-emerald-200 bg-emerald-50 p-2 text-xs text-emerald-900">
                  {protos.map((p) => <div key={p.id} className="flex items-center justify-between gap-2"><span>Approved prototype <b>{p.number}</b>{p.dieNumber ? `, die ${p.dieNumber}` : ""}: {p.request.slice(0, 80)}</span>{prototypeId === p.id ? <span className="font-medium">Added</span> : <button type="button" onClick={() => applyProto(p)} className="rounded border border-emerald-600 px-2 py-0.5 text-emerald-800 hover:bg-white">Use it</button>}</div>)}
                </div>
              )}
              <label className="col-span-2 block"><span className="text-gray-600">Specs from the estimate</span><span className="ml-1 text-[11px] text-gray-400">(kept on the job for reference, not printed on the ticket)</span><textarea value={f.specs} onChange={(e) => set("specs", e.target.value)} rows={4} className={areaCls} placeholder="Size, stock, inks, coating, die, finishing" /></label>
              <label className="block"><span className="text-gray-600">Artwork</span><select value={f.artworkStatus} onChange={(e) => set("artworkStatus", e.target.value)} className={inputCls}><option value="">Choose...</option>{ARTWORK.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
              {mode === "handoff" && onFile?.terms ? (
                <div className="block"><span className="text-gray-600">Payment terms</span><div className="mt-1 rounded-md bg-gray-50 px-3 py-2 text-xs text-gray-700">{termsLabel(onFile.terms)}<div className="text-gray-400">On file for this customer. Accounting sets these.</div></div></div>
              ) : (
                <label className="block"><span className="text-gray-600">Payment terms{mode === "handoff" && <span className="text-gray-400"> (if you know)</span>}</span><select value={f.paymentTerms} onChange={(e) => set("paymentTerms", e.target.value)} className={inputCls}><option value="">{mode === "handoff" ? "Not sure, CSR will confirm" : "Choose..."}</option>{TERMS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                  {mode === "job" && <span className="mt-1 block text-[11px] text-gray-500">{onFile?.terms ? <>On file: {termsLabel(onFile.terms)}{onFile.by ? ` (set by ${onFile.by})` : ""}.</> : f.companyId || f.newCustomer ? "No terms on file for this customer yet. What you pick here is saved to the customer." : ""}</span>}
                  {mode === "job" && termsDiffer && <label className="mt-1 flex items-center gap-1.5 text-[11px] text-amber-800"><input type="checkbox" checked={f.saveTerms} onChange={(e) => set("saveTerms", e.target.checked)} />Make this the customer's terms from now on (otherwise just this job)</label>}
                </label>
              )}
              {mode === "job" && <label className="col-span-2 block"><span className="text-gray-600">Proof (for Mike, optional)</span><select value={f.hardProof} onChange={(e) => set("hardProof", e.target.value)} className={inputCls}><option value="">Choose...</option>{PROOF.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                <span className="mt-1 block text-[11px] text-gray-500">{proofOnFile ? <>On file for this customer: {PROOF.find(([k]) => k === proofOnFile)?.[1]}.</> : f.companyId || f.newCustomer ? "Nothing on file for this customer yet. What you pick here is saved as their default." : ""}</span>
                {proofOnFile && f.hardProof && f.hardProof !== proofOnFile && <label className="mt-1 flex items-center gap-1.5 text-[11px] text-amber-800"><input type="checkbox" checked={f.saveProof} onChange={(e) => set("saveProof", e.target.checked)} />Make this the customer's default from now on (otherwise just this job)</label>}
              </label>}
              <label className="col-span-2 block"><span className="text-gray-600">Artwork notes</span><Input value={f.artworkNotes} onChange={(e) => set("artworkNotes", e.target.value)} placeholder="Where the files are, or what's coming" /></label>
              <div className="col-span-2"><div className="flex items-center justify-between"><label htmlFor="job-deliver-to" className="text-gray-600">Deliver to</label>{custAddress && !f.deliveryAddress.trim() && <button type="button" onClick={() => set("deliveryAddress", custAddress)} className="text-xs text-brand-600 hover:underline">Use the customer's address</button>}</div><textarea id="job-deliver-to" value={f.deliveryAddress} onChange={(e) => set("deliveryAddress", e.target.value)} rows={2} className={areaCls} placeholder="Where this job ships" /></div>
              <label className="col-span-2 block"><span className="text-gray-600">Shipping instructions</span><Input value={f.shippingNotes} onChange={(e) => set("shippingNotes", e.target.value)} placeholder="Dock hours, liftgate, split shipments" /></label>
              <label className="col-span-2 block"><span className="text-gray-600">Anything else agreed with the customer</span><textarea value={f.specialNotes} onChange={(e) => set("specialNotes", e.target.value)} rows={2} className={areaCls} /></label>
              <label className="block"><span className="text-gray-600">Sales rep</span><select value={f.salesRepId} onChange={(e) => set("salesRepId", e.target.value)} className={inputCls}><option value="">{mode === "handoff" ? "Me" : "None / house"}</option>{reps.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
              {mode === "job" && <>
                <label className="block"><span className="text-gray-600">Job # <span className="text-gray-400">(FileMaker # through Dec 31; from January leave blank for the next number)</span></span><Input value={f.jobNumber} onChange={(e) => set("jobNumber", e.target.value)} autoComplete="off" />
                  <span className="mt-1 flex items-center gap-1.5 text-xs text-gray-700"><input type="checkbox" checked={f.digital} onChange={(e) => set("digital", e.target.checked)} />Digital press job (adds -D to the number Godzilla assigns)</span>
                  <span className="mt-1 flex items-center gap-1.5 text-xs text-gray-700"><input type="checkbox" checked={!!f.pressCheck} onChange={(e) => set("pressCheck", e.target.checked)} />Press check</span></label>
                <label className="block"><span className="text-gray-600">Priority</span><select value={f.priority} onChange={(e) => set("priority", e.target.value)} className={inputCls}><option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option><option value="URGENT">Urgent</option></select></label>
                <label className="block"><span className="text-gray-600">Estimated hours <span className="text-gray-400">(optional)</span></span><Input value={f.estimatedHours} onChange={(e) => set("estimatedHours", e.target.value)} inputMode="decimal" /></label>
              </>}
            </div>
          </div>

          <div className="space-y-3">
            <div className="rounded-md bg-gray-50 p-3">
              <div className="text-xs font-medium uppercase text-gray-500">{mode === "handoff" ? "Before it can go to CSR" : "Checklist"}</div>
              <ul className="mt-2 space-y-1">{checks.map(([label, ok]) => <li key={label} className={`flex items-center gap-1.5 text-xs ${ok ? "text-emerald-700" : "text-gray-500"}`}>{ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}{label}</li>)}</ul>
            </div>
            {mode === "job" && f.paymentTerms !== "net30" && f.paymentTerms !== "cod" && Number(f.quotedPrice) > 0 && <div className="rounded-md bg-sky-50 p-3 text-xs text-sky-900">Entering this job drafts the {f.paymentTerms === "prepaid" ? "prepaid" : "50% deposit"} invoice for accounting. It can't go to press until that's paid and a proof is approved.</div>}
            {err && <div className="rounded-md bg-red-50 p-2 text-xs text-red-700">{err}</div>}
            <Button className="w-full" onClick={submit} disabled={busy || !ready}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : mode === "handoff" ? "Send to Customer Service" : "Enter job"}</Button>
            <Button variant="outline" className="w-full" onClick={onClose}>Close for now</Button>
            <p className="text-center text-[11px] text-gray-500">What you typed is kept on this computer until the job is entered.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
