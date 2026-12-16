"use client";

// Purchase order printout (Carrie 12/1/26), laid out like C&D's FileMaker PO #58463:
// PO # and logo across the top, Due / Date / Salesperson / CSR / Job No. / Estimate No.
// on the right, the vendor block, five Qty / Description / Unit Cost / Amount rows,
// Notes to Vendor, the total, and the IMPORTANT NOTICE at the bottom.
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { isPaperPo } from "@/lib/paper-po";

/* eslint-disable @typescript-eslint/no-explicit-any */
const usd = (n: any) => (n === null || n === undefined || n === "" ? "" : `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const day = (v: any) => (v ? new Date(v).toLocaleDateString("en-US", { timeZone: "UTC" }) : "");

export default function PurchaseOrderPrint() {
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<{ purchaseOrder: any; job: any } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    fetch(`/api/purchase-orders/${id}`).then(async (r) => { const j = await r.json(); if (!r.ok) setErr(j.error || "Could not load"); else setD(j); }).catch(() => setErr("Could not load"));
  }, [id]);
  if (err) return <div style={{ padding: 40, fontFamily: "Arial" }}>{err}. Sign in to Godzilla and try again.</div>;
  if (!d) return <div style={{ padding: 40, fontFamily: "Arial" }}>Loading...</div>;
  const po = d.purchaseOrder, job = d.job || {};
  const lines: any[] = Array.isArray(po.lines) ? po.lines : [];
  const rows = [...lines, ...Array(Math.max(0, 5 - lines.length)).fill(null)].slice(0, 5);
  const paper = isPaperPo(po);
  const paperRows = [...lines, ...Array(Math.max(0, 5 - lines.length)).fill(null)];
  const first = (n?: string | null) => (n || "").split(" ")[0];
  const box: React.CSSProperties = { border: "1.5px solid #222", minHeight: 22, padding: "1px 6px" };
  const hdr = (label: string, value: any, big = false) => (
    <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "baseline", gap: 6, marginTop: 3 }}>
      <span style={{ fontWeight: 700, fontSize: 12 }}>{label}</span><span style={{ minWidth: 110, fontSize: big ? 16 : 15, fontWeight: big ? 700 : 400 }}>{value}</span>
    </div>
  );
  const contact = (label: string, value: any) => (
    <div style={{ display: "flex", gap: 8, marginTop: 4, fontSize: 13 }}><span style={{ width: 48, textAlign: "right", fontWeight: 700 }}>{label}</span><span>{value || ""}</span></div>
  );
  return (
    <div className="po">
      <style>{`
        @page { size: letter; margin: 0.45in; }
        body { background: #fff; }
        .po { font-family: Arial, Helvetica, sans-serif; color: #111; max-width: 7.6in; margin: 0 auto; padding: 24px 0; }
        .noprint { margin-bottom: 16px; display: flex; gap: 8px; align-items: center; }
        .noprint button { background: #15803d; color: #fff; border: 0; padding: 8px 16px; border-radius: 6px; font-size: 14px; cursor: pointer; }
        .lines td { vertical-align: top; }
        @media print { .noprint { display: none; } .po { padding: 0; } }
      `}</style>
      <div className="noprint"><button onClick={() => window.print()}>Print PO</button>{po.status === "cancelled" && <span style={{ color: "#b91c1c", fontWeight: 700 }}>This PO is cancelled</span>}</div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.1fr 1fr", alignItems: "start" }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 19 }}>Purchase Order #</div>
          <div style={{ fontWeight: 700, fontSize: 32, marginLeft: 24 }}>{po.poNumber}</div>
          {po.status === "cancelled" && <div style={{ fontWeight: 900, fontSize: 18, color: "#b91c1c" }}>CANCELLED</div>}
          <div style={{ display: "flex", gap: 40, marginTop: 14, fontSize: 12, fontWeight: 700 }}>
            <div>Vendor No.<div style={{ ...box, width: 110, fontWeight: 400, fontSize: 13 }}>{po.vendorNumber || ""}</div></div>
            <div>Account #<div style={{ ...box, width: 100, fontWeight: 400, fontSize: 13 }}>{po.accountNumber || ""}</div></div>
          </div>
          <div style={{ marginTop: 10, fontSize: 20, fontWeight: 700, borderBottom: "1.5px solid #222", display: "inline-block", minWidth: 160 }}>{po.vendor}</div>
        </div>
        <div style={{ textAlign: "center" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/cd-logo.png" alt="C&D Printing and Packaging" style={{ width: 190, marginTop: 6 }} />
          <div style={{ marginTop: 26, textAlign: "left", marginLeft: 40 }}>
            {contact("Phone", po.vendorPhone)}{contact("Fax", po.vendorFax)}{contact("Cell #", po.vendorCell)}{contact("email", po.vendorEmail)}
          </div>
        </div>
        <div>
          <div style={{ textAlign: "right", fontStyle: "italic", fontWeight: 700, fontSize: 18, marginRight: 90 }}>Due</div>
          {po.expectedDate && <div style={{ textAlign: "right", fontSize: 15 }}>{day(po.expectedDate)}</div>}
          {hdr("Date", day(po.orderDate || po.createdAt))}
          {hdr("Salesperson", first(job.salesRep?.name || job.repName))}
          {hdr("CSR", (first(job.csr?.name) || "").toUpperCase())}
          {hdr("Job No.", job.jobNumber || "", true)}
          {hdr("Estimate No.", job.estimateNumber || "", true)}
        </div>
      </div>

      {paper && (
        <div style={{ marginTop: 12, fontSize: 15, display: "grid", gridTemplateColumns: "auto 1fr", columnGap: 8, rowGap: 3 }}>
          <b>Customer</b><span>{job.order?.company?.name || ""}</span>
          <b>Job Title</b><span>{job.name || ""}</span>
        </div>
      )}
      {paper ? (
        <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 12, tableLayout: "fixed", fontSize: 13 }}>
          <colgroup>{["11%", "9%", "28%", "10%", "9%", "10%", "10%", "5%", "8%"].map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
          <thead><tr>{["Parent Size", "Qty", "Stock Description", "KIND", "Txt/CV", "Price/m", "Total", "No. out", "Cut to:"].map((h) => <th key={h} style={{ border: "1.5px solid #222", background: "#d9d9d9", padding: "4px 3px", fontSize: 12, WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }}>{h}</th>)}</tr></thead>
          <tbody>{paperRows.map((l, i) => (
            <tr key={i} style={{ height: 34, breakInside: "avoid" }}>
              {[l?.size, l?.qty && Number(String(l.qty).replace(/,/g, "")).toLocaleString("en-US"), l?.description, l?.kind, l?.type, l && usd(l.unitCost), l && usd(l.amount), l?.out, l?.cut].map((v, c) => (
                <td key={c} style={{ border: "1.5px solid #222", padding: "4px 4px", textAlign: c === 2 ? "left" : "center", wordBreak: "break-word" }}>{v || ""}</td>
              ))}
            </tr>
          ))}</tbody>
        </table>
      ) : (
      <table className="lines" style={{ width: "100%", borderCollapse: "collapse", marginTop: 16 }}>
        <colgroup><col style={{ width: "9%" }} /><col style={{ width: "63%" }} /><col style={{ width: "14%" }} /><col style={{ width: "14%" }} /></colgroup>
        <thead><tr style={{ background: "#444", color: "#fff", fontWeight: 700, fontSize: 15 }}>
          <td style={{ padding: "3px 6px", textAlign: "center" }}>Qty</td><td style={{ padding: "3px 6px" }}>DESCRIPTION</td><td style={{ padding: "3px 6px", textAlign: "center" }}>Unit Cost</td><td style={{ padding: "3px 6px", textAlign: "center" }}>Amount</td>
        </tr></thead>
        <tbody>{rows.map((l, i) => (
          <tr key={i} style={{ borderBottom: "3px solid #222", height: 104 }}>
            <td style={{ padding: 4 }}><div style={{ ...box, textAlign: "center", fontSize: 15 }}>{l?.qty || ""}</div></td>
            <td style={{ padding: 4 }}><div style={{ border: "1.5px solid #222", height: 92, padding: "2px 6px", fontSize: 17, whiteSpace: "pre-wrap", wordBreak: "break-word", overflow: "hidden" }}>{l?.description || ""}</div></td>
            <td style={{ padding: 4 }}><div style={{ ...box, textAlign: "right", fontSize: 14 }}>{l ? usd(l.unitCost) : ""}</div></td>
            <td style={{ padding: 4 }}><div style={{ ...box, textAlign: "right", fontSize: 14 }}>{l ? usd(l.amount) : ""}</div></td>
          </tr>
        ))}</tbody>
      </table>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 190px", gap: 12, marginTop: 4 }}>
        <div>
          <div style={{ fontWeight: 700, fontStyle: "italic", fontSize: 16, borderBottom: "1.5px solid #222" }}>Notes to Vendor:</div>
          <div style={{ border: "1.5px solid #222", minHeight: 90, padding: "4px 8px", fontSize: 14, whiteSpace: "pre-wrap", wordBreak: "break-word", marginTop: 4 }}>{po.notes || ""}</div>
        </div>
        <div style={{ border: "2px solid #222", textAlign: "center", padding: "6px 4px", alignSelf: "start", marginTop: 6 }}>
          <div style={{ fontWeight: 700, fontSize: 24 }}>Total:</div>
          <div style={{ fontWeight: 700, fontSize: 30 }}>{usd(po.totalAmount || 0)}</div>
        </div>
      </div>

      <div style={{ textAlign: "center", marginTop: 10 }}>
        <div style={{ fontFamily: "'Courier New', monospace", fontWeight: 700, fontSize: 16, textDecoration: "underline" }}>IMPORTANT NOTICE</div>
        <div style={{ fontFamily: "'Times New Roman', serif", fontSize: 15 }}>Must Follow Supplied Proofs for Position &amp; Size (Do not proceed without our Proofs)</div>
        <div style={{ fontFamily: "'Times New Roman', serif", fontSize: 15 }}>C&amp;D Printing will <i><u>NOT</u></i> pay for <i><u>ANY</u></i> overs Unless permitted &amp; documented on this Purchase Order</div>
        <div style={{ fontWeight: 700, fontStyle: "italic", fontSize: 19 }}>Please return all unused work back to C&amp;D Printing with completion of Job.</div>
      </div>
    </div>
  );
}
