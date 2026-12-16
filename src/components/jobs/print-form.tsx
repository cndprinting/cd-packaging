"use client";

// The typing, saving and printing behind the one-page forms that fill in from a job ticket
// (Proof Form, Dermazone Quality Assurance; Carrie and Kelsey 12/16/26). Every box can be typed
// over. Only what was changed is kept, on the job under `field`; the ticket itself doesn't change.
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { stripRich } from "@/lib/rich-text";

/* eslint-disable @typescript-eslint/no-explicit-any */
export const plain = (v: any) => stripRich(String(v ?? "")).replace(/^\s*(\*\*|##)+\s*/, "").replace(/\s+/g, " ").trim();
export const num = (v: any) => (typeof v === "number" ? v.toLocaleString("en-US") : plain(v));
/** The job's [quantity, description] rows: its versions, or the job itself when it has none. */
export const jobRows = (job: any): [string, string][] => {
  const lines: any[] = job.lineItems || [];
  return lines.length ? lines.map((l) => [l.quantity ? num(l.quantity) : "", plain([l.description, l.productCode].filter(Boolean).join(" "))]) : [[num(job.quantity), plain(job.description || job.name)]];
};

export function usePrintForm(field: "proofForm" | "qaForm", fromTicket: (job: any) => Record<string, string>, mirror: Record<string, string> = {}) {
  const { id } = useParams<{ id: string }>();
  const [job, setJob] = useState<any>(null);
  const [err, setErr] = useState("");
  const [mine, setMine] = useState<Record<string, string>>({}); // only what was typed over
  const [locked, setLocked] = useState(false);
  const [status, setStatus] = useState("");
  const saved = useRef("{}");
  useEffect(() => {
    fetch(`/api/jobs/${id}`).then(async (r) => { const x = await r.json(); if (!r.ok || !x.job) { setErr(x.error || "Could not load"); return; } const f = x.job[field] || {}; saved.current = JSON.stringify(f); setMine(f); setJob(x.job); }).catch(() => setErr("Could not load"));
    fetch("/api/auth/session").then((r) => r.json()).then((d) => setLocked(!!d.user?.ticketViewOnly)).catch(() => {});
  }, [id, field]);

  const base = job ? fromTicket(job) : {};
  const unset = (k: string): string => (mirror[k] ? val(mirror[k]) : base[k] ?? "");
  const val = (k: string): string => mine[k] ?? unset(k);
  const store = async (next: Record<string, string>) => {
    const body = JSON.stringify(next);
    if (body === saved.current) return;
    setStatus("Saving...");
    try {
      const r = await fetch(`/api/jobs/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [field]: next }) });
      const x = await r.json().catch(() => ({}));
      if (r.ok) saved.current = body;
      setStatus(r.ok ? "Saved" : x.error || "That change did not save. Check your connection and try again.");
    } catch { setStatus("That change did not save. Check your connection and try again."); }
  };
  const set = (k: string, v: string) => {
    const next = { ...mine };
    if (v === unset(k)) delete next[k]; else next[k] = v;
    setMine(next);
    return next;
  };
  const T = (k: string, label: string, style: React.CSSProperties = {}) => (
    <div className="f" style={style}>
      {!locked && <input className="noprint" aria-label={label} maxLength={300} value={val(k)} onChange={(e) => set(k, e.target.value)} onBlur={() => store(mine)} />}
      <span className={locked ? "" : "onlyprint"}>{val(k)}</span>
    </div>
  );
  const C = (k: string, label: string, size = 13) => (
    <button type="button" role="checkbox" aria-checked={val(k) === "X"} aria-label={label} disabled={locked} className="ck" style={{ width: size, height: size, fontSize: size - 2, lineHeight: `${size - 2}px` }} onClick={() => store(set(k, val(k) === "X" ? "" : "X"))}>{val(k) === "X" ? "X" : ""}</button>
  );
  const changed = Object.keys(mine).length > 0;
  const notReady = err ? <div style={{ padding: 40, fontFamily: "Arial" }}>{err}. Sign in to Godzilla and try again.</div> : !job ? <div style={{ padding: 40, fontFamily: "Arial" }}>Loading...</div> : null;
  // Keeps its size when the status changes, so the form never moves under the cursor.
  const toolbar = (name: string) => (
    <div className="noprint tools">
      <button type="button" onClick={() => window.print()} style={{ background: "#15803d", color: "#fff", border: 0 }}>Print {name}</button>
      <a href={`/dashboard/jobs/${id}/print`} style={{ color: "#15803d" }}>Job ticket</a>
      {!locked && <button type="button" disabled={!changed} onClick={() => { if (window.confirm("Clear everything typed on this form and fill it in from the job ticket again?")) { setMine({}); store({}); } }} style={{ background: "#fff", border: "1px solid #999", fontWeight: 400, opacity: changed ? 1 : 0.4 }}>Start over from the ticket</button>}
      <span style={{ color: "#444" }}>{locked ? "View only" : "Type in any yellow box. Changes here stay on this form; the job ticket doesn't change."}</span>
      <span style={{ flexBasis: "100%", height: 18 }}>{status && <b role="status" style={{ color: /did not save|can't|only/i.test(status) ? "#b00000" : "#15803d" }}>{status}</b>}</span>
    </div>
  );
  return { job, notReady, val, T, C, toolbar };
}

export const PRINT_FORM_CSS = `
  html, body { background: #fff; }
  .pf { font-family: Arial, Helvetica, sans-serif; color: #000; width: 7.6in; margin: 0 auto; padding: 16px 0 24px; font-size: 13px; }
  .pf .f { border: 1px dotted #555; min-height: 20px; font-family: 'Times New Roman', Times, serif; font-size: 14px; overflow: hidden; }
  .pf .f input { width: 100%; box-sizing: border-box; height: 20px; border: 0; background: #fff7c2; font: inherit; color: #000; padding: 0 4px; display: block; }
  .pf .f input:focus { outline: 2px solid #15803d; outline-offset: -2px; background: #fff; }
  .pf .f span { display: block; padding: 1px 4px; min-height: 18px; overflow-wrap: anywhere; }
  .pf .f .onlyprint { display: none; }
  .pf .ck { border: 1.5px solid #000; background: #fff; padding: 0; font-weight: 700; color: #000; cursor: pointer; flex: none; text-align: center; }
  .pf .row { display: flex; align-items: center; gap: 6px; }
  .pf .tools { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; border-bottom: 1px solid #ddd; padding-bottom: 10px; margin-bottom: 14px; font-size: 13px; }
  .pf .tools button { border-radius: 8px; padding: 9px 18px; font-size: 14px; font-weight: 700; cursor: pointer; }
  @media print { .pf { padding: 0; } .pf .noprint { display: none !important; } .pf .f .onlyprint { display: block; } }
`;
