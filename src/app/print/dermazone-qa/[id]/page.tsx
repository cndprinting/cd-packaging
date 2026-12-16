"use client";

// Dermazone Quality Assurance Form (Kelsey 12/16/26), laid out like C&D's FileMaker one. It stays
// with the finished job: bindery writes in the counts and shipping copies them to the packing slip.
import { jobRows, plain, PRINT_FORM_CSS, usePrintForm } from "@/components/jobs/print-form";

/* eslint-disable @typescript-eslint/no-explicit-any */
function fromTicket(job: any): Record<string, string> {
  const out: Record<string, string> = { jobNo: job.jobNumber || "", company: job.order?.company?.name || "", po: plain(job.customerPO), title: plain(job.name) };
  jobRows(job).slice(0, 5).forEach(([q, t], i) => { out[`qty${i + 1}`] = q; out[`desc${i + 1}`] = t; });
  return out;
}
const COUNTS = [["packageCount", "PACKAGE COUNT"], ["perBox", "PACKAGES PER BOX"], ["boxCount", "BOX COUNT"], ["totalBoxes", "TOTAL NUMBER OF BOXES"], ["totalFinished", "TOTAL FINISHED COUNT"]] as const;
const RED = "#a30000", BLUE = "#0000a0";

export default function DermazoneQaPage() {
  const { notReady, T, toolbar } = usePrintForm("qaForm", fromTicket);
  if (notReady) return notReady;
  const cell: React.CSSProperties = { fontFamily: "Arial, Helvetica, sans-serif", fontSize: 17, border: "1.5px solid #000" };
  const bullets = (items: string[], color: string) => <div style={{ display: "flex", justifyContent: "space-around", color, fontWeight: 700, margin: "14px 0" }}>{items.map((t) => <span key={t}>* {t}</span>)}</div>;
  return (
    <div className="pf print-color">
      <style>{`
        ${PRINT_FORM_CSS}
        @page { size: 8.5in 11in; margin: 0.4in; }
        .pf .f input { height: 26px; }
        .pf .f span { min-height: 26px; line-height: 24px; }
        .pf .big .f input { height: 44px; text-align: center; }
        .pf .big .f span { min-height: 44px; line-height: 42px; text-align: center; }
        .pf { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      `}</style>
      {toolbar("Dermazone QA")}

      <h1 style={{ color: BLUE, fontSize: 29, fontWeight: 700, textAlign: "center", borderBottom: "1.5px solid #000", paddingBottom: 10, margin: "0 0 12px" }}>DERMAZONE QUALITY ASSURANCE FORM</h1>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
        <div style={{ width: 120 }}><b>Job No.</b>{T("jobNo", "Job number", cell)}</div>
        <div style={{ flex: 1 }}><b>Company</b>{T("company", "Company", cell)}</div>
        <div style={{ width: 170 }}><b>Customer PO#</b>{T("po", "Customer PO", cell)}</div>
      </div>
      <div style={{ marginTop: 10 }}><b>Job Title</b>{T("title", "Job title", { ...cell, fontSize: 14 })}</div>
      <div className="row" style={{ marginTop: 14, gap: 6, fontWeight: 700 }}><span style={{ width: 110, textAlign: "center" }}>QUANTITY</span><span>DESCRIPTION</span></div>
      {[1, 2, 3, 4, 5].map((n) => <div key={n} className="row" style={{ marginBottom: 3, alignItems: "stretch" }}>{T(`qty${n}`, `Quantity ${n}`, { ...cell, width: 110, textAlign: "center" })}{T(`desc${n}`, `Description ${n}`, { ...cell, flex: 1 })}</div>)}

      <div style={{ padding: "0 30px", marginTop: 20 }}>
        <div style={{ color: RED, fontWeight: 700 }}>ALL DERMAZONE JOBS MUST BE 100% ACCURATE ON:</div>
        {bullets(["PACKAGE COUNTS (if applicable)", "BOX COUNTS"], RED)}
        <div style={{ color: BLUE, fontWeight: 700, marginTop: 18 }}>PACKING SLIP MUST BE 100% ACCURATE AND INCLUDE:</div>
        {bullets(["PACKAGE COUNTS", "NUMBER OF PACKS PER BOX"], BLUE)}
        {bullets(["TOTAL BOX COUNT", "TOTAL NUMBER OF BOXES", "TOTAL QTY DELIVERED"], BLUE)}
        <div style={{ fontWeight: 700, fontSize: 15, textAlign: "center", marginTop: 18 }}>DERMAZONE WILL ACCEPT OVERS AS LONG AS THE PACKING SLIP<br />IS ACCURATE WITH ALL OF THESE COUNTS!</div>
      </div>
      <div style={{ borderTop: "3px solid #444", margin: "14px 0 18px" }} />
      <div style={{ display: "flex", justifyContent: "space-between", gap: 30 }}>
        <div className="big" style={{ width: 270, fontSize: 17 }}>
          DATE:{T("date", "Date", { ...cell, width: 170, marginBottom: 14 })}
          Operator Initials:{T("initials", "Operator initials", { ...cell, width: 170 })}
          <div style={{ color: RED, fontSize: 18, textAlign: "center", marginTop: 18, lineHeight: 1.3 }}>Fill out and keep this form with the finished job. Shipping dept. will need it for an ACCURATE PACKING SLIP!</div>
        </div>
        <div className="big">{COUNTS.map(([k, l]) => <div key={k} className="row" style={{ justifyContent: "flex-end", marginBottom: 5, gap: 10 }}><b style={{ fontSize: 15 }}>{l}</b>{T(k, l, { ...cell, width: 170 })}</div>)}</div>
      </div>
    </div>
  );
}
