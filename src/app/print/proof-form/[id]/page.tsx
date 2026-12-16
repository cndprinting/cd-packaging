"use client";

// Proof Form (Carrie 12/16/26): the 8.5 x 11 sheet that goes out with a proof, laid out like
// C&D's FileMaker one. It fills in from the job ticket and every box can be typed over. What the
// CSR changes is kept on the job for this sheet only; the ticket itself doesn't change.
import { jobRows, plain, PRINT_FORM_CSS, usePrintForm } from "@/components/jobs/print-form";

/* eslint-disable @typescript-eslint/no-explicit-any */
const ROWS = [1, 2, 3, 4, 5];

/** What each box says until someone types over it. */
function fromTicket(job: any): Record<string, string> {
  const co = job.order?.company || {}, tc = job.ticketCustomer || {};
  const lines: any[] = job.lineItems || [];
  const ink = (f: any, b: any, v: any) => [plain(f), plain(b) && `Back: ${plain(b)}`, plain(v)].filter(Boolean);
  const out: Record<string, string> = {
    jobNo: job.jobNumber || "", contact: plain(job.contactName), company: co.name || "", address: tc.address ?? co.address ?? "", city: tc.city ?? co.city ?? "", state: tc.state ?? co.state ?? "", zip: tc.zip ?? co.zip ?? "",
    phone: tc.phone ?? co.phone ?? "", fax: tc.fax ?? "", po: plain(job.customerPO), title: plain(job.name),
    date: new Date().toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "numeric" }),
  };
  jobRows(job).slice(0, 5).forEach(([q, t], i) => { out[`qty${i + 1}`] = q; out[`desc${i + 1}`] = t; });
  const proofs = String(job.proofsNote || "").split(/\r?\n/).map(plain).filter(Boolean);
  if (!proofs.length) { proofs.push("PDF"); if (["customer", "internal"].includes(job.hardProof)) proofs.push("Hard proof"); }
  proofs.slice(0, 3).forEach((p, i) => { out[`proof${i + 1}`] = p; });
  // Customers see this sheet: stock rows with a paper price on them ("MAC $231.00/M") stay off it.
  const stock = (Array.isArray(job.stockLines) && job.stockLines.length ? job.stockLines.map((s: any) => s.description) : [job.stockDescription]).map(plain).filter((s: string) => s && !s.includes("$"));
  stock.slice(0, 6).forEach((s: string, i: number) => { out[`stock${i + 1}`] = s; });
  const inks = lines.some((l) => l.inkSpec) ? [...new Set(lines.map((l) => plain(l.inkSpec)).filter(Boolean))] : ink(job.inkFront, job.inkBack, job.varnish);
  inks.slice(0, 5).forEach((s, i) => { out[`ink${i + 1}`] = s; });
  return out;
}

export default function ProofFormPage() {
  const { notReady, T, C, toolbar } = usePrintForm("proofForm", fromTicket, { poLine: "po" });
  if (notReady) return notReady;
  const bar = { borderTop: "3px double #000", margin: "5px 0" };
  const serif = "'Times New Roman', Times, serif";

  return (
    <div className="pf print-color">
      <style>{`
        ${PRINT_FORM_CSS}
        @page { size: 8.5in 11in; margin: 0.3in 0.4in; }
        .pf .gray .f { background: #ececec; border: 1px solid #000; border-top: 0; min-height: 22px; }
        @media print { .pf .f { min-height: 18px; } .pf .f span { padding: 0 4px; min-height: 16px; line-height: 16px; } .pf .gray .f { min-height: 21px; } .pf .legal { line-height: 1.22 !important; } }
      `}</style>
      {toolbar("Proof Form")}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
        <div className="row"><b><i style={{ fontSize: 16 }}>Job#</i></b>{T("jobNo", "Job number", { width: 110, fontStyle: "italic" })}</div>
        <div style={{ textAlign: "center", fontWeight: 700, fontSize: 13, lineHeight: 1.25 }}>C&amp;D Printing Company<br />12150 28th Street North<br />St. Petersburg, FL 33716<br />Phone (727) 572-9999 &nbsp; Fax (727) 573-5839</div>
        <div className="row"><b>Proof Number</b>{T("proofNumber", "Proof number", { width: 70 })}</div>
      </div>
      <div style={bar} />
      <div style={{ display: "flex", justifyContent: "space-between", gap: 40 }}>
        <div style={{ width: "50%" }}>
          {T("contact", "Contact")}{T("company", "Company")}{T("address", "Address")}{T("address2", "Address, second line")}
          <div className="row" style={{ gap: 3 }}>{T("city", "City", { flex: 3 })},{T("state", "State", { width: 40 })}{T("zip", "Zip", { flex: 1.3 })}</div>
        </div>
        <div style={{ width: "36%" }}>
          {([["date", "Date"], ["phone", "Phone"], ["fax", "Fax"], ["po", "P.O. Number"]] as const).map(([k, l]) => <div key={k} className="row"><b style={{ width: 84, textAlign: "right", fontSize: 12 }}>{l}</b>{T(k, l, { flex: 1 })}</div>)}
        </div>
      </div>
      <div style={bar} />
      <div className="row"><b style={{ width: 62, fontSize: 15 }}>Proofs</b>{[1, 2, 3].map((n) => <div key={n} style={{ width: "19%" }}>{T(`proof${n}`, `Proof type ${n}`, { fontWeight: 700 })}</div>)}</div>
      <div className="row" style={{ marginTop: 5 }}><b><i style={{ fontSize: 18 }}>Description</i></b>{T("title", "Description", { flex: 1 })}</div>
      <div style={bar} />

      <b style={{ fontSize: 17 }}>Quantity</b>
      <div style={{ display: "flex", gap: 14 }}>
        <div style={{ width: "62%" }}>
          {ROWS.map((n) => <div key={n} className="row">{C(`ckQty${n}`, `Check quantity ${n}`)}{T(`qty${n}`, `Quantity ${n}`, { width: 84, fontWeight: 700 })}{T(`desc${n}`, `Quantity ${n} description`, { flex: 1 })}</div>)}
          <div className="row" style={{ marginTop: 8 }}>{C("ckPo", "Check PO number")}<b style={{ fontFamily: serif, width: 44 }}>Po#.</b>{T("poLine", "PO number", { width: 220, fontWeight: 700, fontSize: 17 })}</div>
          <div className="row" style={{ marginTop: 8, alignItems: "flex-start" }}>{C("ckStock", "Check stock")}<b style={{ fontFamily: serif, width: 44 }}>Stock:</b><div style={{ flex: 1 }}>{[1, 2, 3, 4, 5, 6].map((n) => <div key={n}>{T(`stock${n}`, `Stock line ${n}`)}</div>)}</div></div>
          <div className="row" style={{ marginTop: 8, alignItems: "flex-start" }}>{C("ckInk", "Check ink")}<b style={{ fontFamily: serif, width: 44 }}>Ink:</b><div style={{ flex: 1 }}>{ROWS.map((n) => <div key={n}>{T(`ink${n}`, `Ink line ${n}`)}</div>)}</div></div>
        </div>
        <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
          <div className="row" style={{ gap: 2 }}>{T("sideA", "Extra box", { width: 34 })}{T("sideB", "Extra line", { flex: 1 })}</div>
          <div style={{ fontFamily: serif, fontWeight: 700, fontSize: 14, lineHeight: 1.28, marginTop: 10 }}>
            <div style={{ fontSize: 22, textDecoration: "underline" }}>NOTE:</div>
            These are the proofs for your printing project. Please inspect them carefully and clearly mark any changes you wish to have made on the proof. Be sure to check the following: pagination, color breaks, spelling, defaulted type, positioning, photo positions, folds and trims. Please indicate below what actions we are to take.
          </div>
        </div>
      </div>
      <div className="gray" style={{ marginTop: 8 }}>
        <div style={{ border: "1px solid #000", background: "#ececec", padding: "2px 4px", fontWeight: 700, fontStyle: "italic" }}>CHANGES:</div>
        {[1, 2, 3, 4, 5].map((n) => <div key={n}>{T(`change${n}`, `Changes line ${n}`)}</div>)}
      </div>

      <div className="legal" style={{ fontFamily: serif, fontSize: 13.5, lineHeight: 1.35, marginTop: 8 }}>
        I have checked this proof for accuracy of copy, art and final product. I have indicated on the proof any corrections which are to be made by C&amp;D Printing Co. The corrections or alterations which are marked are the only alterations for which C&amp;D Printing Co. will be responsible. <b>I understand that I will be charged for any customer alterations made after my job has been released to C&amp;D Printing Co.</b> PLEASE NOTE: Customer alterations can be expensive and should be kept to minimum.<br />
        Any errors which I may have overlooked, I will accept as my responsibility. If I have chosen not to check a corrected proof, I will accept responsibility for any errors which may not be corrected in the final product.
      </div>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 8, marginTop: 26, fontSize: 13 }}><b><i>Customer Signature</i></b><span style={{ flex: 1.4, borderBottom: "1px solid #000" }} /><b>Date</b><span style={{ flex: 1, borderBottom: "1px solid #000" }} /></div>
      <div style={{ display: "flex", justifyContent: "space-around", marginTop: 14, fontFamily: serif, fontWeight: 700, fontSize: 14 }}>
        <div className="row">{C("okPrint", "OK to print as submitted", 22)}OK to print as submitted</div><div className="row">{C("okCorrect", "Corrections, submit new proof", 22)}Corrections, submit new proof</div>
      </div>
    </div>
  );
}
