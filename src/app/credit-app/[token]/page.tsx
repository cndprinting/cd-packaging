"use client";

// Customer's online credit application (Benjy 12/11/26). No login; the link in the email is the key.
// Mirrors Denise's paper form page by page. Progress is kept in this browser (never the SSNs or
// account numbers) so a half-done form survives a reload.
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import {
  ACCOUNT_TYPES, FILE_KINDS, FILE_MAX, FORMS, RELATIONS, SECRET_KEYS, blankAffiliate, blankAnswers, blankBank, blankGuarantor, blankOwner, blankPrincipal, blankRelease, blankTrade, missing,
  type CreditAnswers,
} from "@/lib/credit-app";
import { GUARANTY_CAPACITY, GUARANTY_TITLE, INTRO, RELEASE_TEXT, SIGN_CAPACITY, TERMS, TERMS_HEAD, TERMS_LAW, WARRANTY, guarantyText, witnessLine } from "@/lib/credit-app-text";

/* eslint-disable @typescript-eslint/no-explicit-any, @next/next/no-img-element */
type FileRow = { id: string; kind: string; name: string; size: number };

function setPath<T>(obj: T, path: string, value: unknown): T {
  const keys = path.split(".");
  const out: any = Array.isArray(obj) ? [...(obj as any)] : { ...(obj as any) };
  let o = out;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i];
    o[k] = Array.isArray(o[k]) ? [...o[k]] : { ...o[k] };
    o = o[k];
  }
  o[keys[keys.length - 1]] = value;
  return out;
}
const getPath = (obj: any, path: string) => path.split(".").reduce((o, k) => (o == null ? o : o[k]), obj);
/** Copy for the browser's saved progress: every SSN, account number and tax ID blanked. */
const withoutSecrets = (v: any): any => Array.isArray(v) ? v.map(withoutSecrets) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET_KEYS.includes(k) ? "" : withoutSecrets(x)])) : v;

type FormCtx = { x: CreditAnswers; set: (path: string, v: unknown) => void; gaps: [string, string][]; ro: boolean };
const Ctx = createContext<FormCtx | null>(null);
const useForm = () => useContext(Ctx) as FormCtx;

// Field helpers live outside the page so inputs keep focus while typing.
const T = ({ id, label, req, half, secret, type, auto, placeholder, wide }: { id: string; label: string; req?: boolean; half?: boolean; secret?: boolean; type?: string; auto?: string; placeholder?: string; wide?: boolean }) => {
  const { x, set, gaps, ro } = useForm();
  const g = gaps.find(([k]) => k === id)?.[1];
  return (
    <label className={`block ${wide ? "sm:col-span-2" : half ? "" : ""}`}>
      <span className="mb-1 block text-xs font-medium text-gray-700">{label}{req && <span className="text-[#ED1C24]" aria-hidden> *</span>}{secret && <span className="ml-1 font-normal text-gray-400">(encrypted)</span>}</span>
      <input id={id} type={type || "text"} value={getPath(x, id) ?? ""} onChange={(e) => set(id, e.target.value)} disabled={ro} required={req} aria-invalid={!!g} aria-describedby={g ? `${id}-err` : undefined}
        autoComplete={secret ? "off" : auto} inputMode={secret ? "numeric" : undefined} placeholder={placeholder}
        className={`w-full rounded-md border px-3 py-2 text-sm text-gray-900 focus:border-[#27AAE1] focus:outline-none focus:ring-2 focus:ring-[#27AAE1]/30 disabled:bg-gray-50 ${g ? "border-red-400" : "border-gray-300"}`} />
      {g && <span id={`${id}-err`} className="mt-1 block text-xs text-red-600">{g}</span>}
    </label>
  );
};
const Addr = ({ base, req, label = "Street address" }: { base: string; req?: boolean; label?: string }) => (
  <>
    <T id={`${base}.address`} label={label} req={req} wide auto="street-address" />
    <div className="grid grid-cols-3 gap-3 sm:col-span-2">
      <T id={`${base}.city`} label="City" req={req} auto="address-level2" />
      <T id={`${base}.state`} label="State" req={req} auto="address-level1" />
      <T id={`${base}.zip`} label="Zip code" req={req} auto="postal-code" />
    </div>
  </>
);
const Radio = ({ id, opts, legend, req }: { id: string; opts: [string, string][]; legend: string; req?: boolean }) => {
  const { x, set, gaps, ro } = useForm();
  const g = gaps.find(([k]) => k === id)?.[1];
  return (
    <fieldset className="sm:col-span-2" aria-invalid={!!g}>
      <legend className="mb-1 text-xs font-medium text-gray-700">{legend}{req && <span className="text-[#ED1C24]" aria-hidden> *</span>}</legend>
      <div className="flex flex-wrap gap-2">
        {opts.map(([v, l]) => (
          <label key={v} className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm ${getPath(x, id) === v ? "border-[#27AAE1] bg-sky-50" : g ? "border-red-300" : "border-gray-300"}`}>
            <input type="radio" name={id} value={v} checked={getPath(x, id) === v} onChange={() => set(id, v)} disabled={ro} id={`${id}-${v}`} />{l}
          </label>
        ))}
      </div>
      {g && <span className="mt-1 block text-xs text-red-600">{g}</span>}
    </fieldset>
  );
};
const Check = ({ id, children }: { id: string; children: React.ReactNode }) => {
  const { x, set, gaps, ro } = useForm();
  const g = gaps.find(([k]) => k === id)?.[1];
  return (
    <div>
      <label className={`flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm ${getPath(x, id) ? "border-emerald-300 bg-emerald-50" : g ? "border-red-400 bg-red-50" : "border-gray-300 bg-white"}`}>
        <input id={id} type="checkbox" className="mt-0.5 h-4 w-4" checked={!!getPath(x, id)} onChange={(e) => set(id, e.target.checked)} disabled={ro} aria-invalid={!!g} />
        <span className="text-gray-800">{children}</span>
      </label>
      {g && <span className="mt-1 block text-xs text-red-600">{g}</span>}
    </div>
  );
};
const Section = ({ n, title, note, id, children }: { n: number; title: string; note?: string; id?: string; children: React.ReactNode }) => (
  <section id={id} className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm print:break-inside-avoid print:shadow-none">
    <h2 className="text-base font-semibold text-gray-900"><span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#ED1C24] text-xs text-white">{n}</span>{title}</h2>
    {note && <p className="mt-1 text-sm text-gray-500">{note}</p>}
    <div className="mt-4 space-y-4">{children}</div>
  </section>
);
const Rows = ({ k, max, min = 0, blank, item, label, gapId }: { k: "affiliates" | "principals" | "trade" | "banks" | "owners" | "guarantors"; max: number; min?: number; blank: () => any; item: (i: number) => React.ReactNode; label: string; gapId?: string }) => {
  const { x, set, gaps, ro } = useForm();
  const rows = x[k] as any[];
  const g = gapId ? gaps.find(([id]) => id === gapId)?.[1] : null;
  return (
    <div id={gapId} className="space-y-3">
      {g && <div className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">{g}</div>}
      {rows.map((_, i) => (
        <div key={i} className="rounded-md border border-gray-200 p-3">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-gray-500">
            <span>{label} {i + 1}</span>
            {!ro && rows.length > min && <button type="button" onClick={() => set(k, rows.filter((__, j) => j !== i))} className="font-normal normal-case text-gray-500 underline hover:text-red-600">Remove</button>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">{item(i)}</div>
        </div>
      ))}
      {!ro && rows.length < max && <button type="button" onClick={() => set(k, [...rows, blank()])} className="rounded-md border border-dashed border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50">+ Add {label.toLowerCase()}</button>}
    </div>
  );
};

export default function CreditAppPage() {
  const { token } = useParams<{ token: string }>();
  const [info, setInfo] = useState<{ customerName: string; contactName: string | null; expiresAt: string; files: FileRow[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [x, setX] = useState<CreditAnswers>(blankAnswers());
  const [files, setFiles] = useState<FileRow[]>([]);
  const [signorOther, setSignorOther] = useState(false);
  const [gaps, setGaps] = useState<[string, string][]>([]);
  const [busy, setBusy] = useState(false);
  const [upBusy, setUpBusy] = useState<string | null>(null);
  const [upErr, setUpErr] = useState<string | null>(null);
  const loaded = useRef(false);
  const store = `cd-credit-app-${token}`;
  const today = useMemo(() => new Date(), []);

  useEffect(() => {
    fetch(`/api/public/credit-app?t=${encodeURIComponent(token)}`).then(async (r) => {
      const d = await r.json();
      if (!r.ok) { if (d.submitted) setDone(true); else setErr(d.error || "This link isn't valid."); return; }
      setInfo(d.app); setFiles(d.app.files || []);
      let start = blankAnswers(d.app.customerName, d.app.company?.phone || "");
      if (d.app.company) start = { ...start, company: { ...start.company, address: d.app.company.address || "", city: d.app.company.city || "", state: d.app.company.state || "", zip: d.app.company.zip || "" } };
      try { const saved = JSON.parse(localStorage.getItem(store) || "null"); if (saved?.answers) { start = { ...start, ...saved.answers }; setSignorOther(!!saved.signorOther); } } catch { /* ignore */ }
      setX(start); loaded.current = true;
    }).catch(() => setErr("Could not load the form. Please check your connection and try again."));
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!loaded.current || done) return;
    try { localStorage.setItem(store, JSON.stringify({ answers: withoutSecrets(x), signorOther })); } catch { /* ignore */ }
  }, [x, signorOther, done, store]);

  const set = (path: string, v: unknown) => setX((cur) => setPath(cur, path, v));

  const submit = async () => {
    const answers = signorOther ? x : { ...x, signor: blankAnswers().signor };
    const g = missing({ ...answers, principals: answers.principals, trade: answers.trade });
    setGaps(g);
    if (g.length) { document.getElementById("fix-list")?.scrollIntoView({ behavior: "smooth" }); return; }
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/public/credit-app", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ t: token, answers }) });
      const d = await r.json();
      if (!r.ok) { if (d.missing) setGaps(d.missing); if (d.submitted) setDone(true); setErr(d.error || "Could not send the form."); document.getElementById("fix-list")?.scrollIntoView({ behavior: "smooth" }); return; }
      setDone(true);
      try { localStorage.removeItem(store); } catch { /* ignore */ }
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch { setErr("Could not send the form. Please check your connection and try again; nothing you typed was lost."); }
    finally { setBusy(false); }
  };

  const upload = async (kind: string, file: File | undefined) => {
    if (!file) return;
    setUpErr(null);
    if (file.size > FILE_MAX) { setUpErr("That file is over 4 MB. Please attach a smaller copy, or email it to Denise."); return; }
    setUpBusy(kind);
    try {
      const fd = new FormData(); fd.append("t", token); fd.append("kind", kind); fd.append("file", file);
      const r = await fetch("/api/public/credit-app/file", { method: "POST", body: fd });
      const d = await r.json();
      if (!r.ok) { setUpErr(d.error || "Upload failed"); return; }
      setFiles((f) => [...f.filter((y) => y.kind !== kind), d.file]);
    } catch { setUpErr("Upload failed. Please try again."); }
    finally { setUpBusy(null); }
  };
  const removeFile = async (f: FileRow) => {
    await fetch(`/api/public/credit-app/file?t=${encodeURIComponent(token)}&id=${f.id}`, { method: "DELETE" }).catch(() => {});
    setFiles((all) => all.filter((y) => y.id !== f.id));
  };

  const ro = done;
  const signer = x.sign.name.trim();
  const gs = x.guarantors;

  return (
    <div className="min-h-screen bg-gray-50 print:bg-white">
      <div className="h-1 bg-gradient-to-r from-[#ED1C24] to-[#27AAE1] print:hidden" />
      <main className="mx-auto max-w-3xl px-4 py-8">
        <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <img src="/cd-logo.png" alt="C&D Printing and Packaging" width={160} height={60} className="mb-2 h-auto w-40" />
            <div className="text-xs text-gray-500">12150 28th Street North, St. Petersburg, FL 33716 · 727-572-9999</div>
          </div>
          <div className="text-right">
            <h1 className="text-2xl font-bold text-gray-900">Credit Application</h1>
            {info && <div className="text-sm text-gray-600">{info.customerName}</div>}
            <div className="text-xs text-gray-500">Date: {today.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}</div>
          </div>
        </header>

        {done && (
          <div className="mb-6 rounded-lg border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-900" role="status">
            <div className="text-base font-semibold">Thank you. Your credit application has been sent to C&amp;D.</div>
            <p className="mt-1">Denise Nessmith in accounting will review it and be in touch. Questions: 727-403-6330.</p>
            {info && <button type="button" onClick={() => window.print()} className="mt-3 rounded-md border border-emerald-300 bg-white px-4 py-2 font-medium text-emerald-800 hover:bg-emerald-100 print:hidden">Print or save a copy for your records</button>}
          </div>
        )}
        {err && !info && <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700" role="alert">{err}</div>}

        {info && (
          <Ctx.Provider value={{ x, set, gaps, ro }}>
          <form onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate className="space-y-5">
            {!done && <div className="rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
              <p>{INTRO}</p>
              <p className="mt-2">Fields marked <span className="text-[#ED1C24]">*</span> are required. Social Security, tax ID and account numbers are encrypted and seen only by C&amp;D&apos;s accounting team. Your progress is saved on this device as you go (except those numbers).</p>
            </div>}

            <Section n={1} title="Your business">
              <div className="grid gap-3 sm:grid-cols-2">
                <T id="company.name" label="Account name (Applicant / Buyer)" req wide auto="organization" />
                <T id="company.phone" label="Business phone" req type="tel" auto="tel" />
                <T id="company.fax" label="Fax" type="tel" />
                <Addr base="company" req />
                <T id="company.billAddress" label="Billing address (if different)" wide />
                <div className="grid grid-cols-3 gap-3 sm:col-span-2">
                  <T id="company.billCity" label="City" /><T id="company.billState" label="State" /><T id="company.billZip" label="Zip code" />
                </div>
                <T id="company.nature" label="Nature of business" req />
                <T id="company.started" label="Date business started" placeholder="e.g. 2004" />
                <T id="company.taxId" label="Federal Tax ID (Social Security or FEI #)" req secret />
                <T id="company.taxExempt" label="Sales tax exemption # (if applicable)" />
                <Radio id="company.form" legend="Form of business" req opts={FORMS} />
                {x.company.form === "owned" && <T id="company.formOwnedBy" label="Owned by" req wide />}
                {x.company.form === "other" && <T id="company.formOther" label="Other, explain" req wide />}
              </div>
              <div>
                <h3 className="mb-2 text-sm font-medium text-gray-800">Companies affiliated with Applicant <span className="font-normal text-gray-400">(if any)</span></h3>
                <Rows k="affiliates" max={5} blank={blankAffiliate} label="Affiliated company" item={(i) => <>
                  <T id={`affiliates.${i}.name`} label="Name" wide />
                  <Addr base={`affiliates.${i}`} label="Address" />
                  <Radio id={`affiliates.${i}.relation`} legend="Relationship" opts={RELATIONS} />
                  {x.affiliates[i]?.relation === "other" && <T id={`affiliates.${i}.explain`} label="Other, explain" wide />}
                </>} />
              </div>
            </Section>

            <Section n={2} title="Principals / officers / partners">
              <Rows k="principals" max={6} min={1} blank={blankPrincipal} label="Principal" gapId="principals" item={(i) => <>
                <T id={`principals.${i}.name`} label="Name" req={i === 0} />
                <T id={`principals.${i}.title`} label="Title" req={i === 0} />
                <T id={`principals.${i}.address`} label="Home address" wide />
                <T id={`principals.${i}.ssn`} label="Social Security #" secret />
                <T id={`principals.${i}.phone`} label="Home phone" type="tel" />
              </>} />
            </Section>

            <Section n={3} title="Trade references" note="Suppliers who give you credit now. At least two, with phone numbers.">
              <Rows k="trade" max={8} blank={blankTrade} label="Reference" gapId="trade" item={(i) => <>
                <T id={`trade.${i}.name`} label="Name" />
                <T id={`trade.${i}.phone`} label="Telephone #" type="tel" />
                <T id={`trade.${i}.address`} label="Address" wide />
                <T id={`trade.${i}.highCredit`} label="Highest amount of credit in last 2 years ($)" />
              </>} />
            </Section>

            <Section n={4} title="Bank references / loans / deposit accounts" note="In the last 3 years. At least one bank with a phone number.">
              <Rows k="banks" max={6} blank={blankBank} label="Bank" gapId="banks" item={(i) => <>
                <T id={`banks.${i}.name`} label="Bank name" />
                <T id={`banks.${i}.phone`} label="Telephone #" type="tel" />
                <T id={`banks.${i}.address`} label="Address" wide />
                <T id={`banks.${i}.contact`} label="Person to contact" />
                <T id={`banks.${i}.account`} label="Account # / loan # and amount" secret />
              </>} />
              <p className="text-sm text-gray-600">Please provide a current financial statement and last year&apos;s tax return with this application (attach them in step 8).</p>
            </Section>

            <Section n={5} title="Owner information" note="Business owners (shareholders, partners, LLC members, etc.).">
              <Rows k="owners" max={6} blank={blankOwner} label="Owner" item={(i) => <>
                <T id={`owners.${i}.name`} label="Name" />
                <T id={`owners.${i}.percent`} label="Percent of ownership" placeholder="%" />
                <Addr base={`owners.${i}`} label="Home address" />
                <T id={`owners.${i}.ssn`} label="Social Security #" secret />
                <T id={`owners.${i}.phone`} label="Home phone" type="tel" />
                <T id={`owners.${i}.spouse`} label="Spouse's name" />
              </>} />
              <div className="rounded-md border border-gray-200 p-3">
                <h3 className="text-sm font-medium text-gray-800">If the business is less than 3 years old</h3>
                <p className="mb-3 text-xs text-gray-500">List any prior business name you have operated under, or your prior employer&apos;s name.</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <T id="prior.name" label="Prior business name / employer" />
                  <T id="prior.address" label="Address of prior business / employer" />
                  <Radio id="prior.kind" legend="This was my" opts={[["business", "Prior business"], ["employee", "Prior employer"]]} />
                </div>
              </div>
              <div className="rounded-md border border-gray-200 p-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Radio id="family.answer" legend="Have you or a family member been in this type of business in the last 5 years?" opts={[["yes", "Yes"], ["no", "No"]]} />
                  {x.family.answer === "yes" && <>
                    <T id="family.name" label="Family member's name" wide />
                    <Addr base="family" label="Family member's address" />
                    <T id="family.bizName" label="Business name" wide />
                    <T id="family.bizAddress" label="Business address" wide />
                    <div className="grid grid-cols-3 gap-3 sm:col-span-2"><T id="family.bizCity" label="City" /><T id="family.bizState" label="State" /><T id="family.bizZip" label="Zip code" /></div>
                  </>}
                </div>
              </div>
            </Section>

            <Section n={6} title="Signer information">
              <label className="flex items-start gap-3 text-sm text-gray-800">
                <input type="checkbox" className="mt-0.5 h-4 w-4" checked={signorOther} onChange={(e) => setSignorOther(e.target.checked)} disabled={ro} />
                The person signing this application is someone other than the applicant or a business owner listed above.
              </label>
              {signorOther && <div className="grid gap-3 sm:grid-cols-2">
                <T id="signor.name" label="Signer's name" wide />
                <Addr base="signor" label="Home address" />
                <T id="signor.phone" label="Home phone #" type="tel" />
                <T id="signor.ssn" label="Social Security #" secret />
                <T id="signor.relationship" label="Relationship" />
              </div>}
            </Section>

            <Section n={7} title="Authorization to release credit experience" note={RELEASE_TEXT.head}>
              <div className="grid gap-3 sm:grid-cols-2">
                <T id="release.bankName" label="Name of financial institution" req />
                <T id="release.phone" label="Telephone #" type="tel" />
                <T id="release.bankAddress" label="Address of financial institution" wide />
                {!ro && x.banks[0]?.name && !x.release.bankName && <button type="button" onClick={() => setX((c) => ({ ...c, release: { ...c.release, bankName: c.banks[0].name, bankAddress: c.banks[0].address, phone: c.banks[0].phone } }))} className="justify-self-start text-sm text-[#1f8fc2] underline sm:col-span-2">Same as {x.banks[0].name}</button>}
              </div>
              <div className="space-y-2">
                {x.release.accounts.map((_, i) => (
                  <div key={i} className="grid gap-3 rounded-md border border-gray-200 p-3 sm:grid-cols-3">
                    <label className="block"><span className="mb-1 block text-xs font-medium text-gray-700">Account type</span>
                      <select value={x.release.accounts[i].type} onChange={(e) => set(`release.accounts.${i}.type`, e.target.value)} disabled={ro} className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm">
                        <option value="">Choose</option>{ACCOUNT_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select></label>
                    <T id={`release.accounts.${i}.account`} label="Account #" secret />
                    <T id={`release.accounts.${i}.contact`} label="Person to contact" />
                  </div>
                ))}
                {!ro && x.release.accounts.length < 4 && <button type="button" onClick={() => set("release.accounts", [...x.release.accounts, blankRelease()])} className="rounded-md border border-dashed border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50">+ Add account</button>}
              </div>
              <p className="text-sm text-gray-700">{RELEASE_TEXT.body}</p>
              <Check id="release.agreed">I authorize and direct the financial institution above to release my credit experience to C &amp; D. {RELEASE_TEXT.bank}</Check>
            </Section>

            <Section n={8} title="Documents" note="PDF or photo, up to 4 MB each. Optional here; you can also email them to Denise.">
              {FILE_KINDS.map(([k, l]) => {
                const f = files.find((y) => y.kind === k);
                if (k === "tax_card" && !x.company.taxExempt.trim() && !f) return null;
                return (
                  <div key={k} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-gray-200 p-3">
                    <div className="text-sm"><div className="font-medium text-gray-800">{l}{k === "tax_card" && <span className="font-normal text-gray-500"> (you entered a tax exemption #)</span>}</div>{f && <div className="text-xs text-emerald-700">Attached: {f.name} ({Math.max(1, Math.round(f.size / 1024))} KB)</div>}</div>
                    {!ro && <div className="flex items-center gap-2">
                      {f && <button type="button" onClick={() => removeFile(f)} className="text-xs text-gray-500 underline hover:text-red-600">Remove</button>}
                      <label className="cursor-pointer rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-800 hover:bg-gray-50">
                        {upBusy === k ? "Uploading..." : f ? "Replace" : "Attach file"}
                        <input type="file" className="sr-only" accept=".pdf,image/*" onChange={(e) => { upload(k, e.target.files?.[0]); e.target.value = ""; }} disabled={!!upBusy} aria-label={`Attach ${l}`} />
                      </label>
                    </div>}
                  </div>
                );
              })}
              {upErr && <div className="text-sm text-red-600" role="alert">{upErr}</div>}
            </Section>

            <Section n={9} title="Terms of credit and signature">
              <div className="max-h-96 overflow-y-auto rounded-md border border-gray-200 bg-gray-50 p-4 text-xs leading-relaxed text-gray-800 print:max-h-none print:overflow-visible" tabIndex={0} aria-label="Terms of credit">
                <p className="mb-2 font-semibold">{TERMS_HEAD}</p>
                <ol className="list-decimal space-y-1.5 pl-5">{TERMS.map((t, i) => <li key={i}>{t}</li>)}</ol>
                <p className="mt-2">{TERMS_LAW}</p>
                <p className="mt-3 text-center font-semibold">LIMITED WARRANTY</p>
                <p className="font-semibold underline">{WARRANTY}</p>
                <p className="mt-3 font-semibold">{SIGN_CAPACITY}</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2 text-sm text-gray-700">Applicant name: <strong>{x.company.name || "(enter it in step 1)"}</strong></div>
                <T id="sign.name" label="Your full name (this is your signature)" req auto="name" />
                <T id="sign.title" label="Your title" req auto="organization-title" />
              </div>
              <Check id="sign.agreed">
                I have read and agree to the Terms of Credit above. I am signing {signer ? <strong>as {signer}</strong> : "with my typed name"}, personally and as an authorized representative of {x.company.name || "the Applicant"}, on {today.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}. I agree that my typed name is my electronic signature.
              </Check>
            </Section>

            <Section n={10} title="Personal guaranty" note="At least one guarantor. Each guarantor signs personally.">
              <div className="max-h-96 overflow-y-auto rounded-md border border-gray-200 bg-gray-50 p-4 text-xs leading-relaxed text-gray-800 print:max-h-none print:overflow-visible" tabIndex={0} aria-label="Personal guaranty">
                <p className="mb-2 text-center font-semibold uppercase">{GUARANTY_TITLE}</p>
                {guarantyText(x.company.name).map((t, i) => <p key={i} className="mb-2">{t}</p>)}
                <p className="mb-2">{witnessLine(today)}</p>
                <p className="font-semibold">{GUARANTY_CAPACITY}</p>
              </div>
              <Rows k="guarantors" max={3} min={1} blank={blankGuarantor} label="Guarantor" gapId="guarantors" item={(i) => <>
                <div className="flex items-end gap-2 sm:col-span-2">
                  <div className="flex-1"><T id={`guarantors.${i}.name`} label="Print name" req={i === 0} /></div>
                  {!ro && i === 0 && signer && gs[0]?.name !== signer && <button type="button" onClick={() => set("guarantors.0.name", signer)} className="mb-2 text-sm text-[#1f8fc2] underline">That&apos;s me ({signer})</button>}
                </div>
                <Addr base={`guarantors.${i}`} label="Home address" req={!!gs[i]?.name} />
                <T id={`guarantors.${i}.ssn`} label="Social Security #" req={!!gs[i]?.name} secret />
                <T id={`guarantors.${i}.phone`} label="Telephone #" req={!!gs[i]?.name} type="tel" />
                <div className="sm:col-span-2">
                  <Check id={`guarantors.${i}.agreed`}>I, <strong>{gs[i]?.name || "(name above)"}</strong>, sign this Personal Guaranty in my individual and personal capacity, and agree my typed name is my electronic signature.</Check>
                </div>
              </>} />
            </Section>

            <div id="fix-list">
              {gaps.length > 0 && !done && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">
                  <div className="font-semibold">Please fix {gaps.length === 1 ? "this" : `these ${gaps.length} things`} before sending:</div>
                  <ul className="mt-2 list-disc space-y-0.5 pl-5">{gaps.map(([id, m]) => <li key={id}><a href={`#${id}`} className="underline" onClick={(e) => { e.preventDefault(); const el = document.getElementById(id); el?.scrollIntoView({ behavior: "smooth", block: "center" }); (el as HTMLInputElement | null)?.focus?.(); }}>{m}</a></li>)}</ul>
                </div>
              )}
              {err && info && !done && <div className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700" role="alert">{err}</div>}
            </div>

            {!done && <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
              <p className="text-xs text-gray-500">Sent securely to C&amp;D Printing. Link good until {new Date(info.expiresAt).toLocaleDateString("en-US", { month: "long", day: "numeric" })}.</p>
              <button type="submit" disabled={busy} className="rounded-md bg-[#ED1C24] px-6 py-3 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">{busy ? "Sending..." : "Sign and send to C&D"}</button>
            </div>}
          </form>
          </Ctx.Provider>
        )}
      </main>
    </div>
  );
}
