"use client";

// FLEXPACK — flexible packaging estimator on Nitay's engine (Benjy 11/30/26).
//
// Left: talk to it. Type the job in plain English or drop in a PDF ("5,000 stand-up pouches 5x8x3,
// matte, zipper, 3 flavors") and the assistant fills in the job. Right: the same job as fields,
// editable by hand, priced live. Every number comes from Nitay's engine (the one behind the website),
// priced to C&D's chosen gross margin (Nitay 11/30: "20/30/40" means the resulting margin, not markup). The old HP-workbook calculator lives at /dashboard/flexpack/hp.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

type Any = Record<string, any>;
type Opt = { key: string; label: string; premium?: number };
type Options = { products: Opt[]; pouchStructures: Opt[]; labelStructures: Opt[]; colors: Opt[]; zippers: Opt[]; finishes: Opt[]; rushes: Opt[]; press: { maxWidthIn: number; maxRepeatIn: number } };
type Pricing = { mode: "markup" | "margin"; pct: number };
type Msg = { role: "user" | "assistant"; text: string; file?: string; error?: boolean };

const money = (v: number) => `$${(Number.isFinite(v) ? v : 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const inp = "w-full rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-sm text-gray-900 focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600";
const lbl = "text-xs font-medium uppercase tracking-wide text-gray-500";
const PRESETS = [20, 30, 40];
const DIRECT_LIMIT = 3 * 1024 * 1024; // smaller files go straight in the request; bigger ones via storage

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className={lbl}>{label}</span>
      <div className="mt-1">{children}</div>
      {hint && <span className="mt-0.5 block text-[11px] text-gray-400">{hint}</span>}
    </label>
  );
}
function Line({ k, v, strong, accent }: { k: string; v: string; strong?: boolean; accent?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 py-1 ${strong ? "mt-1 border-t border-gray-200 pt-2" : ""}`}>
      <span className={`text-sm ${strong ? "font-semibold text-gray-900" : "text-gray-600"}`}>{k}</span>
      <span className={`font-mono text-sm tabular-nums ${accent ? "font-semibold text-teal-700" : strong ? "font-semibold text-gray-900" : "text-gray-800"}`}>{v}</span>
    </div>
  );
}
const numIn = (v: string) => (v === "" ? NaN : Number(v));
const shown = (v: any) => (Number.isFinite(v) ? String(v) : "");

const toBase64 = (file: File) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(",")[1] || "");
  r.onerror = () => reject(r.error);
  r.readAsDataURL(file);
});

export default function FlexPackPage() {
  const [options, setOptions] = useState<Options | null>(null);
  const [spec, setSpec] = useState<Any | null>(null);
  const [pricing, setPricing] = useState<Pricing>({ mode: "margin", pct: 40 });
  const [result, setResult] = useState<Any | null>(null);
  const [zip, setZip] = useState("");
  const [shipping, setShipping] = useState<Any | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [draftQuoteId, setDraftQuoteId] = useState<string | null>(null);
  const [quoteNumber, setQuoteNumber] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  // Assistant
  const [chat, setChat] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [thinking, setThinking] = useState<string | null>(null);
  const chatEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/flexpack/price").then((r) => r.json()).then((d) => {
      if (d.options) setOptions(d.options);
      setSpec((s: Any | null) => s || d.defaultSpec);
    }).catch(() => setMsg("Could not load FlexPack."));
    fetch("/api/companies").then((r) => r.json()).then((d) => setCompanies(d.companies || [])).catch(() => {});
  }, []);

  // Reopen a saved FlexPack quote (Resume / Edit from Quotes & Estimates).
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("draftId");
    if (!id) return;
    fetch(`/api/quotes?id=${id}`).then((r) => r.json()).then((d) => {
      const q = d.quote || (Array.isArray(d.quotes) ? d.quotes[0] : null);
      if (!q?.specs) return;
      try {
        const p = JSON.parse(q.specs);
        if (p.method !== "flexpack") return;
        if (p.flexForm && !p.spec) { window.location.href = `/dashboard/flexpack/hp?draftId=${id}`; return; }
        if (p.spec) setSpec(p.spec);
        if (p.pricing) setPricing({ mode: "margin", pct: Number(p.pricing.pct) || 40 });
        if (Array.isArray(p.chat)) setChat(p.chat);
        setCustomerName(q.customerName || ""); setJobTitle(q.productName || ""); setNotes(q.notes || "");
        setDraftQuoteId(q.id); setQuoteNumber(q.quoteNumber);
      } catch { /* not ours */ }
    }).catch(() => {});
  }, []);

  // Live price whenever the job or the markup changes.
  useEffect(() => {
    if (!spec) return;
    const t = setTimeout(() => {
      fetch("/api/flexpack/price", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ spec, pricing, zip: /^\d{5}$/.test(zip.trim()) ? zip.trim() : "" }) })
        .then((r) => r.json()).then((d) => { setResult(d.result || null); setShipping(d.shipping || null); }).catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [spec, pricing, zip]);

  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [chat, thinking]);

  const set = useCallback((k: string, v: any) => setSpec((s: Any | null) => ({ ...(s || {}), [k]: v })), []);
  const setProduct = (p: string) => setSpec((s: Any | null) => {
    const base: Any = { ...(s || {}), product: p };
    if (p === "roll_label") { base.structure = "label_white_bopp"; base.colors = "cmyk"; base.finish = base.finish || "none"; }
    else if (!options?.pouchStructures.some((o) => o.key === base.structure)) { base.structure = "matte_barrier"; base.colors = "cmyk_w"; }
    if (p === "stand_up_pouch" && !base.zipper) base.zipper = "ptc";
    if (p === "flat_pouch" && (base.zipper === "slider" || !base.zipper)) base.zipper = base.zipper === "slider" ? "ptc" : "none";
    if (p !== "stand_up_pouch" && p !== "flat_pouch") delete base.zipper;
    if (p !== "roll_label") delete base.finish;
    if (p !== "stand_up_pouch") delete base.gusset_in;
    return base;
  });

  const send = async () => {
    const message = text.trim();
    if ((!message && !file) || thinking || !spec) return;
    const history = chat.filter((m) => !m.error).map((m) => ({ role: m.role, text: m.text }));
    setChat((c) => [...c, { role: "user", text: message || "(file attached)", file: file?.name }]);
    setText("");
    const f = file; setFile(null);
    try {
      let filePayload: Any | undefined;
      if (f) {
        if (f.size <= DIRECT_LIMIT) {
          setThinking("Reading the file…");
          filePayload = { name: f.name, data: await toBase64(f) };
        } else {
          setThinking("Uploading the file…");
          const { uploadFile } = await import("@/lib/upload-client");
          const up = await uploadFile(f);
          if (!up.ok || !up.data.url) throw new Error(up.data.message || up.data.error || "Upload failed");
          filePayload = { name: f.name, url: up.data.url };
        }
      }
      setThinking("Working it out…");
      const r = await fetch("/api/flexpack/assist", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ history, message, spec, pricing, file: filePayload }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "The assistant didn't answer.");
      if (d.spec) setSpec(d.spec);
      if (d.pricing) setPricing({ mode: "margin", pct: Number(d.pricing.pct) || 40 });
      if (d.result) setResult(d.result);
      setChat((c) => [...c, { role: "assistant", text: d.reply }]);
    } catch (e: any) {
      setChat((c) => [...c, { role: "assistant", text: e?.message || "Something went wrong.", error: true }]);
    } finally { setThinking(null); }
  };

  const label = (list: Opt[] | undefined, key: string) => list?.find((o) => o.key === key)?.label || key;
  const describe = () => {
    if (!spec || !options) return "";
    const size = spec.product === "rollstock" ? `${spec.slit_width_in}" slit x ${spec.cutoff_in}" cutoff`
      : `${spec.width_in} x ${spec.height_in}${spec.product === "stand_up_pouch" ? ` x ${spec.gusset_in}` : ""}"`;
    const structures = [...options.pouchStructures, ...options.labelStructures];
    const bits = [label(options.products, spec.product), size, label(structures, spec.structure), label(options.colors, spec.colors)];
    if ((spec.product === "stand_up_pouch" || spec.product === "flat_pouch") && spec.zipper && spec.zipper !== "none") bits.push(label(options.zippers, spec.zipper));
    if (spec.product === "roll_label" && spec.finish && spec.finish !== "none") bits.push(label(options.finishes, spec.finish));
    bits.push(`${spec.skus} design${spec.skus === 1 ? "" : "s"}`);
    if (spec.rush !== "standard_15_day") bits.push(label(options.rushes, spec.rush));
    return bits.join(" · ");
  };

  const save = async () => {
    if (!customerName.trim() || !jobTitle.trim()) { setMsg("Customer and job title are required."); return; }
    if (!result?.ok) { setMsg("Finish the job so it prices before saving."); return; }
    setBusy(true); setMsg("");
    try {
      // Saved into the main quote table tagged specs.method = "flexpack", like before, so it has every
      // Quotes & Estimates action (send, print, archive, convert to job).
      const specs = JSON.stringify({ method: "flexpack", engine: "nitay", spec, pricing, chat: chat.filter((m) => !m.error).slice(-30) });
      const payload = { customerName, productType: "FLEXIBLE_PACKAGING", productName: jobTitle, description: describe(), quantity: spec!.quantity, unitPrice: result.pricePerUnit, notes, specs };
      const res = draftQuoteId
        ? await fetch("/api/quotes", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: draftQuoteId, ...payload }) })
        : await fetch("/api/quotes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Save failed");
      const q = d.quote || d;
      setDraftQuoteId(q.id); setQuoteNumber(q.quoteNumber);
      setMsg(`Saved as ${q.quoteNumber}. It's in Quotes & Estimates.`);
    } catch (e: any) { setMsg(e.message || "Save failed."); }
    finally { setBusy(false); }
  };

  const convert = async () => {
    if (!draftQuoteId) { setMsg("Save the quote first."); return; }
    setBusy(true); setMsg("");
    try {
      const res = await fetch("/api/quotes", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: draftQuoteId, status: "ACCEPTED" }) });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Could not convert");
      setMsg(d.job?.jobNumber ? `Job ticket ${d.job.jobNumber} created. It's in Jobs & Job Tickets.` : "Quote accepted. Open it in Quotes & Estimates to create the job ticket.");
    } catch (e: any) { setMsg(e.message || "Could not convert."); }
    finally { setBusy(false); }
  };

  const isLabel = spec?.product === "roll_label";
  const isRoll = spec?.product === "rollstock";
  const structures = isLabel ? options?.labelStructures : options?.pouchStructures;
  const effMarkup = result?.ok && result.costTotal > 0 ? Math.round((result.markupAmount / result.costTotal) * 1000) / 10 : null;

  return (
    <div className="mx-auto max-w-[1400px] px-6 py-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold text-gray-900">FlexPack</h1>
            <span className="rounded bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-700">Flexible Packaging Estimator</span>
            {quoteNumber && <span className="font-mono text-xs text-gray-500">{quoteNumber}</span>}
          </div>
          <p className="mt-0.5 text-sm text-gray-500">Nitay&apos;s estimator (HP Indigo 200K, C&amp;D equipment), the same one behind the website price. Type the job or drop in a PDF.</p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/dashboard/flexpack/hp" className="text-xs text-gray-400 hover:text-gray-700">Old HP calculator</Link>
          <Link href="/dashboard/quotes" className="text-sm text-gray-500 hover:text-gray-800">Quotes</Link>
          <button onClick={save} disabled={busy} className="rounded-md bg-teal-700 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50">{draftQuoteId ? "Save changes" : "Save quote"}</button>
          <button onClick={convert} disabled={busy || !draftQuoteId} className="rounded-md border border-gray-300 px-3.5 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-40">Convert to job ticket</button>
        </div>
      </div>
      {msg && <div className="mb-4 rounded-md border border-teal-200 bg-teal-50 px-3 py-2 text-sm text-teal-800">{msg}</div>}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        {/* ── LEFT: the assistant ── */}
        <section className="flex min-h-[560px] flex-col rounded-lg border border-gray-200 bg-white lg:sticky lg:top-4 lg:h-[calc(100vh-140px)]">
          <header className="border-b border-gray-100 px-4 py-2.5">
            <h2 className="text-sm font-semibold text-gray-900">Describe the job</h2>
            <p className="mt-0.5 text-xs text-gray-500">It fills in the fields on the right and prices them. You can keep changing it (&quot;make it 10k&quot;, &quot;gloss instead&quot;, &quot;30% margin&quot;) or edit any field by hand.</p>
          </header>
          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3" aria-live="polite">
            {chat.length === 0 && (
              <div className="rounded-md bg-gray-50 p-3 text-sm text-gray-600">
                <div className="font-medium text-gray-800">For example:</div>
                <ul className="mt-1 list-disc space-y-1 pl-5">
                  <li>5,000 stand-up pouches 5x8x3, matte, zipper, 3 flavors</li>
                  <li>20k flat sachets 3x4 gloss, no zipper, price 10k and 20k</li>
                  <li>Roll labels 3x4 white BOPP, matte laminate, 2 designs, 10,000 total</li>
                  <li>Or attach the customer&apos;s spec sheet or dieline PDF</li>
                </ul>
              </div>
            )}
            {chat.map((m, i) => (
              <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
                <div className={`max-w-[88%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm ${m.role === "user" ? "bg-teal-700 text-white" : m.error ? "border border-red-200 bg-red-50 text-red-800" : "bg-gray-100 text-gray-900"}`}>
                  {m.file && <div className={`mb-1 text-xs ${m.role === "user" ? "text-teal-100" : "text-gray-500"}`}>📎 {m.file}</div>}
                  {m.text}
                </div>
              </div>
            ))}
            {thinking && <div className="text-sm text-gray-500">{thinking}</div>}
            <div ref={chatEnd} />
          </div>
          <div className="border-t border-gray-100 p-3">
            {file && (
              <div className="mb-2 flex items-center justify-between rounded bg-sky-50 px-2 py-1 text-xs text-sky-900">
                <span>📎 {file.name} ({(file.size / 1048576).toFixed(1)} MB)</span>
                <button type="button" className="text-sky-700 hover:underline" onClick={() => setFile(null)}>Remove</button>
              </div>
            )}
            <div className="flex items-end gap-2">
              <label className="cursor-pointer rounded-md border border-gray-300 px-2.5 py-2 text-xs text-gray-700 hover:bg-gray-50" title="Attach a PDF or image">
                Attach
                <input type="file" className="hidden" accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={(e) => { setFile(e.target.files?.[0] || null); e.currentTarget.value = ""; }} />
              </label>
              <textarea
                className={`${inp} min-h-[44px] flex-1 resize-y`} rows={2} value={text} aria-label="Describe the job"
                placeholder="Type the job, then press Enter (Shift+Enter for a new line)"
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
              />
              <button onClick={send} disabled={!!thinking || (!text.trim() && !file)} className="rounded-md bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-40">Send</button>
            </div>
          </div>
        </section>

        {/* ── RIGHT: the job and the price ── */}
        <div className="space-y-5">
          <section className="rounded-lg border border-gray-200 bg-white p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Customer">
                <input className={inp} list="flexpack-customers" placeholder="type to search customers…" value={customerName} onChange={(e) => setCustomerName(e.target.value)} />
                <datalist id="flexpack-customers">{companies.map((c) => <option key={c.id} value={c.name} />)}</datalist>
              </Field>
              <Field label="Job title"><input className={inp} value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder="e.g. Gummy pouches, 3 flavors" /></Field>
            </div>
          </section>

          {spec && options && (
            <section className="rounded-lg border border-gray-200 bg-white p-4">
              <h2 className="mb-3 text-sm font-semibold text-gray-900">Job</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Field label="Product">
                  <select className={inp} value={spec.product} onChange={(e) => setProduct(e.target.value)}>
                    {options.products.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                  </select>
                </Field>
                <Field label={isRoll ? "Quantity (packs)" : isLabel ? "Quantity (labels, all designs)" : "Quantity (all designs)"}>
                  <input className={inp} type="number" min={1} value={shown(spec.quantity)} onChange={(e) => set("quantity", numIn(e.target.value))} />
                </Field>
                <Field label="Designs (SKUs)">
                  <input className={inp} type="number" min={1} value={shown(spec.skus)} onChange={(e) => set("skus", numIn(e.target.value))} />
                </Field>
                {isRoll ? (<>
                  <Field label='Slit width (in)'><input className={inp} type="number" step="0.01" value={shown(spec.slit_width_in)} onChange={(e) => set("slit_width_in", numIn(e.target.value))} /></Field>
                  <Field label='Cutoff / repeat (in)'><input className={inp} type="number" step="0.01" value={shown(spec.cutoff_in)} onChange={(e) => set("cutoff_in", numIn(e.target.value))} /></Field>
                </>) : (<>
                  <Field label="Width (in)"><input className={inp} type="number" step="0.01" value={shown(spec.width_in)} onChange={(e) => set("width_in", numIn(e.target.value))} /></Field>
                  <Field label="Height (in)"><input className={inp} type="number" step="0.01" value={shown(spec.height_in)} onChange={(e) => set("height_in", numIn(e.target.value))} /></Field>
                </>)}
                {spec.product === "stand_up_pouch" && (
                  <Field label="Bottom gusset (in)"><input className={inp} type="number" step="0.01" value={shown(spec.gusset_in)} onChange={(e) => set("gusset_in", numIn(e.target.value))} /></Field>
                )}
                <Field label={isLabel ? "Label stock" : "Film structure"}>
                  <select className={inp} value={spec.structure} onChange={(e) => set("structure", e.target.value)}>
                    {(structures || []).map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                  </select>
                </Field>
                <Field label="Inks">
                  <select className={inp} value={spec.colors} onChange={(e) => set("colors", e.target.value)}>
                    {options.colors.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                  </select>
                </Field>
                {(spec.product === "stand_up_pouch" || spec.product === "flat_pouch") && (
                  <Field label="Zipper">
                    <select className={inp} value={spec.zipper || "none"} onChange={(e) => set("zipper", e.target.value)}>
                      {options.zippers.filter((o) => spec.product === "stand_up_pouch" || o.key !== "slider").map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                    </select>
                  </Field>
                )}
                {isLabel && (
                  <Field label="Coating">
                    <select className={inp} value={spec.finish || "none"} onChange={(e) => set("finish", e.target.value)}>
                      {options.finishes.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                    </select>
                  </Field>
                )}
                <Field label="Turnaround">
                  <select className={inp} value={spec.rush} onChange={(e) => set("rush", e.target.value)}>
                    {options.rushes.map((o) => <option key={o.key} value={o.key}>{o.label}{o.premium ? ` (+${money(o.premium)})` : ""}</option>)}
                  </select>
                </Field>
              </div>
              <p className="mt-2 text-[11px] text-gray-400">Press limits: {options.press.maxWidthIn}&quot; usable width, {options.press.maxRepeatIn}&quot; repeat. A stand-up pouch uses 2 x height + gusset across the web.</p>
            </section>
          )}

          <section className="rounded-lg border border-gray-200 bg-white p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-gray-900">Price</h2>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-xs font-medium text-gray-600">Margin</span>
                {PRESETS.map((p) => (
                  <button key={p} type="button" onClick={() => setPricing((x) => ({ ...x, pct: p }))} className={`rounded-md border px-2.5 py-1 text-xs ${pricing.pct === p ? "border-teal-700 bg-teal-50 font-semibold text-teal-800" : "border-gray-300 text-gray-700 hover:bg-gray-50"}`}>{p}%</button>
                ))}
                <label className="flex items-center gap-1 text-xs text-gray-600">Other
                  <input className="w-16 rounded-md border border-gray-300 px-2 py-1 text-xs" type="number" min={0} value={pricing.pct} aria-label="Margin percent" onChange={(e) => setPricing((x) => ({ ...x, pct: Number(e.target.value) || 0 }))} />%
                </label>
              </div>
            </div>
            {!result ? <p className="text-sm text-gray-500">Pricing…</p>
              : !result.ok ? (
                <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{result.error || `Still needed: ${result.missing.join(", ")}.`}</p>
              ) : (
                <div className="grid gap-5 md:grid-cols-2">
                  <div>
                    <div className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500">Cost (Nitay&apos;s engine)</div>
                    {Object.entries(result.costBreakdown as Record<string, number>).map(([k, v]) => <Line key={k} k={k} v={money(v)} />)}
                    <Line k="Total cost" v={money(result.costTotal)} strong />
                    <Line k="Cost per unit" v={`$${result.costPerUnit.toFixed(4)}`} />
                  </div>
                  <div>
                    <div className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-500">Price</div>
                    <Line k={`${pricing.pct}% margin`} v={money(result.markupAmount)} />
                    {result.skuCharge > 0 && <Line k="Extra designs (changeover)" v={money(result.skuCharge)} />}
                    {result.rushPremium > 0 && <Line k="Rush" v={money(result.rushPremium)} />}
                    <Line k="Price" v={money(result.priceTotal)} strong accent />
                    <Line k="Per unit" v={`$${result.pricePerUnit.toFixed(4)}`} accent />
                    <Line k="Per 1,000" v={money(result.pricePerM)} />
                    <Line k="Gross margin (incl. extras)" v={`${result.marginPct}%${effMarkup != null ? ` (= ${effMarkup}% markup on cost)` : ""}`} />
                    <div className="mt-3 space-y-0.5 text-xs text-gray-500">
                      <div>{result.layout}</div>
                      <div>{result.frames.toLocaleString("en-US")} frames · {result.linearFt.toLocaleString("en-US")} ft · {result.msi.toLocaleString("en-US")} MSI · press {result.pressMinutes} min</div>
                    </div>
                    {result.notes?.length > 0 && <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-amber-800">{result.notes.map((n: string) => <li key={n}>{n}</li>)}</ul>}
                  </div>
                </div>
              )}
          </section>

          <section className="rounded-lg border border-gray-200 bg-white p-4">
            <h2 className="mb-1 text-sm font-semibold text-gray-900">Shipping estimate</h2>
            <p className="mb-3 text-xs text-gray-500">A rough range to give a customer who asks. Ships from St. Petersburg by UPS Ground. Shayla confirms the real freight when the order ships.</p>
            <div>
              <div className="w-40"><Field label="Delivery zip"><input className={inp} inputMode="numeric" maxLength={5} placeholder="33716" value={zip} onChange={(e) => setZip(e.target.value.replace(/\D/g, ""))} /></Field></div>
              <div className="mt-3 text-sm">
                {zip.length < 5 ? <p className="text-gray-500">Type the customer&apos;s zip code.</p>
                  : !shipping ? <p className="text-gray-500">Working it out…</p>
                  : !shipping.ok ? <p className="rounded-md bg-amber-50 px-3 py-2 text-amber-900">{shipping.reason}</p>
                  : (<>
                    <p className="font-medium text-gray-900">{shipping.line}</p>
                    <p className="mt-2 text-xs font-medium uppercase tracking-wide text-gray-500">To paste to the customer</p>
                    <p className="mt-1 rounded-md bg-gray-50 px-3 py-2 text-gray-800">{shipping.customerLine}</p>
                  </>)}
              </div>
            </div>
          </section>

          <section className="rounded-lg border border-gray-200 bg-white p-4">
            <Field label="Quote notes"><textarea className={inp} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          </section>
        </div>
      </div>
    </div>
  );
}
