"use client";

// Customer estimate for C&D Industries (12/11/26). No costs or markup on it.
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { RUN_LABEL, money, unitMoney, type CdiLine } from "@/lib/cdi";

/* eslint-disable @typescript-eslint/no-explicit-any, @next/next/no-img-element */
const date = (v: string) => new Date(v).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" });

export default function CdiEstimatePrint() {
  const { id } = useParams<{ id: string }>();
  const [o, setO] = useState<any>(null);
  const [err, setErr] = useState("");
  useEffect(() => { fetch(`/api/cdi?id=${id}`).then(async (r) => { const d = await r.json(); if (!r.ok) setErr(d.error || "Could not load"); else { setO(d.order); document.title = `C&D Industries estimate ${d.order.number}`; } }).catch(() => setErr("Could not load")); }, [id]);
  if (err || !o) return <div style={{ padding: 40, fontFamily: "Arial" }}>{err || "Loading..."}</div>;
  const td: React.CSSProperties = { padding: "9px 8px", borderBottom: "1px solid #ddd", verticalAlign: "top" }, r: React.CSSProperties = { ...td, textAlign: "right", whiteSpace: "nowrap" };
  const sum = (k: string, v: string, b = false) => <tr><td colSpan={3} style={{ ...r, fontWeight: b ? 700 : 400 }}>{k}</td><td style={{ ...r, fontWeight: b ? 700 : 400, fontSize: b ? 16 : 13 }}>{v}</td></tr>;
  return (
    <div className="est">
      <style>{`@page{size:letter;margin:.6in} body{background:#fff} .est{font-family:Arial,Helvetica,sans-serif;color:#111;max-width:7.3in;margin:0 auto;padding:24px 16px;font-size:13px;line-height:1.5} .noprint button{background:#15803d;color:#fff;border:0;padding:8px 16px;border-radius:6px;font-size:14px;cursor:pointer;margin-bottom:20px} @media print{.noprint{display:none}.est{padding:0}}`}</style>
      <div className="noprint"><button onClick={() => window.print()}>Print or save as PDF</button></div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", borderBottom: "2px solid #111", paddingBottom: 14 }}>
        <div><img src="/cd-logo.png" alt="C&D Printing and Packaging" style={{ width: 160 }} /><div style={{ marginTop: 8 }}>12150 28th Street North, St. Petersburg, FL 33716<br />727-572-9999</div></div>
        <div style={{ textAlign: "right" }}><div style={{ fontSize: 22, fontWeight: 700 }}>C&amp;D Industries</div><div style={{ fontSize: 15 }}>Estimate {o.number}</div><div>{date(o.updatedAt)}</div><div>Good through {date(o.expiresAt)}</div></div>
      </div>
      <div style={{ display: "flex", gap: 60, margin: "18px 0" }}>
        <div><b>For</b><br />{o.customerName}{o.contactName && <><br />{o.contactName}</>}{o.contactEmail && <><br />{o.contactEmail}</>}</div>
        {o.shipTo && <div><b>Ship to</b><div style={{ whiteSpace: "pre-line" }}>{o.shipTo}</div></div>}
        {o.poNumber && <div><b>Your PO</b><br />{o.poNumber}</div>}
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead><tr style={{ background: "#f3f3f3" }}><th style={{ ...td, textAlign: "left" }}>Item</th><th style={r}>Quantity</th><th style={r}>Price each</th><th style={r}>Amount</th></tr></thead>
        <tbody>
          {(o.lines as CdiLine[]).map((l, i) => <tr key={i}><td style={td}><b>{l.name}</b>{l.spec && `, ${l.spec}`}<br /><span style={{ color: "#555" }}>{l.sku} · {RUN_LABEL[l.run]}</span></td><td style={r}>{l.qty.toLocaleString("en-US")}</td><td style={r}>{unitMoney(l.unit)}</td><td style={r}>{money(l.amount)}</td></tr>)}
          {sum("Subtotal", money(o.subtotal))}{o.delivery > 0 && sum("Delivery", money(o.delivery))}{sum(o.taxExempt ? "Sales tax (exempt)" : "Sales tax", money(o.tax))}{sum("Total", money(o.subtotal + o.delivery + o.tax), true)}
        </tbody>
      </table>
      {o.note && <p style={{ whiteSpace: "pre-line" }}>{o.note}</p>}
      <p style={{ marginTop: 18 }}>{o.payTerms === "deposit50" ? "A 50% deposit is due before we place the order." : "Payment in full is due before we place the order."}</p>
    </div>
  );
}
