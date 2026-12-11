"use client";

// A returned credit application, laid out like the paper form (Benjy 12/11/26). Used in the
// Invoices page and on the printable copy. SSNs / account numbers arrive masked unless an owner
// or accounting clicked "Show full numbers".
import { ACCOUNT_TYPES, FILE_KINDS, RELATIONS, formLabel, label } from "@/lib/credit-app";
import { GUARANTY_CAPACITY, GUARANTY_TITLE, SIGN_CAPACITY, TERMS, TERMS_HEAD, TERMS_LAW, WARRANTY, guarantyText, witnessLine } from "@/lib/credit-app-text";

/* eslint-disable @typescript-eslint/no-explicit-any */
const when = (v?: string | null) => (v ? new Date(v).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "");
const line = (...p: (string | undefined | null)[]) => p.filter((s) => s && String(s).trim()).join(", ");
/** SS# that never breaks across lines. */
const ss = (v?: string) => (v ? `SS#\u00a0${v.replace(/-/g, "\u2011")}` : "");

function Row({ k, v }: { k: string; v?: string | null }) {
  return <div className="flex gap-3 border-b border-gray-100 py-1 text-sm"><div className="w-48 shrink-0 text-gray-500">{k}</div><div className="min-w-0 break-words text-gray-900">{v && String(v).trim() ? v : <span className="text-gray-300">-</span>}</div></div>;
}
function Head({ children }: { children: React.ReactNode }) {
  return <h3 className="mb-1 mt-5 border-b-2 border-gray-800 pb-1 text-sm font-bold uppercase tracking-wide text-gray-900 first:mt-0">{children}</h3>;
}

export function CreditAppView({ app, legal = false }: { app: any; legal?: boolean }) {
  const a = app.answers;
  if (!a) return <p className="text-sm text-gray-500">Not filled in yet.</p>;
  const c = a.company;
  const signedOn = app.signedAt ? new Date(app.signedAt) : new Date();
  return (
    <div>
      <Head>Applicant</Head>
      <Row k="Account name" v={c.name} />
      <Row k="Business phone" v={c.phone} />
      <Row k="Fax" v={c.fax} />
      <Row k="Street address" v={line(c.address, c.city, c.state, c.zip)} />
      <Row k="Billing address" v={line(c.billAddress, c.billCity, c.billState, c.billZip) || "Same"} />
      <Row k="Form of business" v={`${formLabel(c.form)}${c.form === "owned" ? `: ${c.formOwnedBy}` : c.form === "other" ? `: ${c.formOther}` : ""}`} />
      <Row k="Nature of business" v={c.nature} />
      <Row k="Date business started" v={c.started} />
      <Row k="Federal Tax ID (SS or FEI #)" v={c.taxId} />
      <Row k="Sales tax exemption #" v={c.taxExempt} />
      {a.affiliates?.map((f: any, i: number) => <Row key={i} k={`Affiliated company ${i + 1}`} v={`${line(f.name, f.address, f.city, f.state, f.zip)}${f.relation ? ` (${label(RELATIONS, f.relation)}${f.explain ? `: ${f.explain}` : ""})` : ""}`} />)}

      <Head>Principals / officers / partners</Head>
      {a.principals?.map((p: any, i: number) => <Row key={i} k={`${i + 1}. ${p.name}`} v={line(p.title, p.address, p.phone && `home ${p.phone}`, ss(p.ssn))} />)}

      <Head>Trade references</Head>
      {a.trade?.map((t: any, i: number) => <Row key={i} k={`${i + 1}. ${t.name}`} v={line(t.phone, t.address, t.highCredit && `high credit (2 yrs) $${String(t.highCredit).replace(/^\$/, "")}`)} />)}

      <Head>Bank references / loans / deposit accounts</Head>
      {a.banks?.map((b: any, i: number) => <Row key={i} k={`${i + 1}. ${b.name}`} v={line(b.phone, b.address, b.contact && `contact ${b.contact}`, b.account && `acct/loan ${b.account}`)} />)}

      <Head>Owner information</Head>
      {a.owners?.length ? a.owners.map((o: any, i: number) => <Row key={i} k={`${i + 1}. ${o.name}`} v={line(o.percent && `${String(o.percent).replace(/%$/, "")}% owner`, line(o.address, o.city, o.state, o.zip), o.phone && `home ${o.phone}`, o.spouse && `spouse ${o.spouse}`, ss(o.ssn))} />) : <Row k="Owners" v="" />}
      <Row k="Prior business / employer" v={a.prior?.name ? `${a.prior.name}${a.prior.address ? `, ${a.prior.address}` : ""}${a.prior.kind ? ` (${a.prior.kind === "business" ? "prior business" : "prior employer"})` : ""}` : ""} />
      <Row k="Family in this business (5 yrs)" v={a.family?.answer === "yes" ? `Yes: ${line(a.family.name, a.family.address, a.family.city, a.family.state, a.family.zip)}; business ${line(a.family.bizName, a.family.bizAddress, a.family.bizCity, a.family.bizState, a.family.bizZip)}` : a.family?.answer === "no" ? "No" : ""} />

      {a.signor?.name && <>
        <Head>Signer information</Head>
        <Row k="Signer" v={line(a.signor.name, a.signor.relationship && `relationship: ${a.signor.relationship}`)} />
        <Row k="Home address" v={line(a.signor.address, a.signor.city, a.signor.state, a.signor.zip)} />
        <Row k="Home phone / SS#" v={line(a.signor.phone, ss(a.signor.ssn))} />
      </>}

      <Head>Authorization to release credit experience</Head>
      <Row k="Financial institution" v={line(a.release?.bankName, a.release?.bankAddress, a.release?.phone)} />
      {a.release?.accounts?.map((r: any, i: number) => <Row key={i} k={label(ACCOUNT_TYPES, r.type) || `Account ${i + 1}`} v={line(r.account && `# ${r.account}`, r.contact && `contact ${r.contact}`)} />)}
      <Row k="Authorized" v={a.release?.agreed ? `Yes, signed by ${app.signedName} ${when(app.signedAt)}` : "No"} />

      <Head>Documents</Head>
      {FILE_KINDS.map(([k, l]) => { const f = app.files?.find((x: any) => x.kind === k); return <Row key={k} k={l} v={f ? f.name : "Not attached"} />; })}

      <Head>Signature (Terms of Credit)</Head>
      <Row k="Applicant" v={c.name} />
      <Row k="Signed by" v={app.signedName ? `${app.signedName}, ${app.signedTitle}` : ""} />
      <Row k="Signed" v={app.signedAt ? `${when(app.signedAt)} (typed name + "I agree"${app.signedIp ? `, from ${app.signedIp}` : ""})` : ""} />

      <Head>Personal guaranty</Head>
      {a.guarantors?.map((g: any, i: number) => <Row key={i} k={`Guarantor ${i + 1}`} v={line(g.name, line(g.address, g.city, g.state, g.zip), g.phone, ss(g.ssn), g.agreed ? `signed ${when(app.signedAt)}` : "NOT signed")} />)}

      {legal && (
        <div className="mt-6 text-[10.5px] leading-snug text-gray-800" style={{ breakBefore: "page" }}>
          <p className="mb-1 text-center text-sm font-bold">TERMS OF CREDIT</p>
          <p className="mb-1 font-semibold">{TERMS_HEAD}</p>
          <ol className="list-decimal space-y-0.5 pl-5">{TERMS.map((t, i) => <li key={i}>{t}</li>)}</ol>
          <p className="mt-1">{TERMS_LAW}</p>
          <p className="mt-2 text-center font-bold">LIMITED WARRANTY</p>
          <p className="font-semibold underline">{WARRANTY}</p>
          <p className="mt-2 font-semibold">{SIGN_CAPACITY}</p>
          <p className="mt-2">Applicant: {c.name}. By: {app.signedName}, {app.signedTitle}, electronically signed {when(app.signedAt)}.</p>
          <p className="mb-1 mt-5 text-center text-sm font-bold uppercase" style={{ breakBefore: "page" }}>{GUARANTY_TITLE}</p>
          {guarantyText(c.name).map((t, i) => <p key={i} className="mb-1">{t}</p>)}
          <p className="mb-1">{witnessLine(signedOn)}</p>
          <p className="font-semibold">{GUARANTY_CAPACITY}</p>
          {a.guarantors?.map((g: any, i: number) => <p key={i} className="mt-1">Guarantor: {g.name}{g.agreed ? `, electronically signed ${when(app.signedAt)}` : " (not signed)"}</p>)}
        </div>
      )}
    </div>
  );
}
