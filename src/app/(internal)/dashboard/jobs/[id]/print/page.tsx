"use client";

// Printed job ticket, laid out like C&D's FileMaker ticket (Darrin's sample
// #263686, 11/20/26) so the floor sees the same paper after the changeover:
// header with DUE / TIME / partials / CSR / Sales, customer block, job
// description rows, Proofs + MAILS + DIE# + notes, Size / Quantity / Stock
// with AA Charges and Vendor Information, the press table with the bindery
// checklist beside it, Press + Bindery instructions, samples / COD / delivery,
// and the two tear-offs (press tag, and the new-die stamp for Darrin's desk).
// Printed on 11 x 17 ledger paper (Kelsey 11/20/26). Quote-request extras go on page 2.
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Loader2 } from "lucide-react";
import { stockOut } from "@/lib/stock-out";
import { parseLine, runStyle, hasRich, stripRich, lookFor, wholeLook, runsToLine } from "@/lib/rich-text";
import { RichTextBox, StyledInput } from "@/components/ui/rich-text-box";
import { upShown } from "@/lib/number-up";

/* eslint-disable @typescript-eslint/no-explicit-any */

const d = (v: any) => (v ? new Date(v).toLocaleDateString("en-US", { timeZone: "UTC", month: "2-digit", day: "2-digit", year: "2-digit" }) : "");
const num = (v: any) => (v === null || v === undefined || v === "" ? "" : typeof v === "number" ? v.toLocaleString("en-US") : String(v));
// Press table X / X is colors only, e.g. "5/0" (Carrie 12/2: "should just be numbers, no words").
const xx = (v: any, back?: any) => {
  const t = String(v ?? "");
  const m = t.match(/(\d+)\s*\/\s*(\d+)/);
  if (m) return `${m[1]}/${m[2]}`;
  const f = t.match(/\d+/)?.[0] || "", b = String(back ?? "").match(/\d+/)?.[0] || "";
  return f || b ? `${f || "0"}/${b || "0"}` : "";
};
const size = (w: any, h: any) => (w || h ? `${w || ""} X ${h || ""}` : "");
const pressName = (p: string) => (/^KOM-/.test(p || "") ? "KOM" : p || "");
const BINDERY: [string, string, string][] = [
  ["score", "Score", "binderyScore"], ["perf", "Perf", "binderyPerf"], ["drill", "Drill", "binderyDrill"], ["pad", "Pad", "binderyPad"],
  ["fold", "Fold", "binderyFold"], ["count", "Count", "binderyCount"], ["stitch", "Stitch", "binderyStitch"], ["collate", "Collate", "binderyCollate"],
  ["pockets", "Pockets", "binderyPockets"], ["glue", "Glue", "binderyGlue"], ["wrap", "Wrap", "binderyWrap"], ["other", "Other", ""],
];
const JOB_TYPES: [string, string][] = [["NEW_ORDER", "New Order"], ["EXACT_REPRINT", "Exact Reprint"], ["REPRINT_WITH_CHANGES", "Reprint With Changes"], ["REPRINT_NEW_FILE", "Reprint New File Supplied"]];

// Notes anywhere: every line prints and wraps (nothing cut off). A line that starts with ** prints red,
// one that starts with ## prints large, **## (or ##**) does both (Carrie 12/3/26: color and size of type).
const MARK = /^\s*(\*\*|##)+\s*/;
const isRed = (l: string) => /^\s*(##)?\*\*/.test(l);
const isBig = (l: string) => /^\s*(\*\*)?##/.test(l);
function Lines({ text, min = 0, lineStyle, upper = true }: { text?: string | null; min?: number; lineStyle?: React.CSSProperties; upper?: boolean }) {
  const lines = String(text || "").split(/\r?\n/);
  while (lines.length < min) lines.push("");
  return <>{lines.map((l, i) => <div key={i} style={{ borderBottom: "1px dotted #333", minHeight: 17, fontWeight: 700, fontSize: 12, paddingLeft: 2, whiteSpace: "pre-wrap", wordBreak: "break-word", textTransform: upper ? "uppercase" : undefined, color: isRed(l) ? "#d00000" : undefined, ...lineStyle, ...(isBig(l) ? { fontSize: 17, minHeight: 23 } : {}) }}><Rich text={l.replace(MARK, "")} /></div>)}</>;
}
// Words formatted in the ticket box (Carrie 12/7/26): size, bold/italic/underline, color.
function Rich({ text }: { text?: string | null }) {
  const t = String(text ?? "");
  if (!hasRich(t)) return <>{t}</>;
  return <>{t.split(/\r?\n/).map((l, k) => <span key={k}>{k > 0 && <br />}{parseLine(l).map((r, i) => <span key={i} style={runStyle(r)}>{r.text}</span>)}</span>)}</>;
}
// Boxes whose words are used elsewhere keep their look in Job.ticketFormat (see lib/rich-text).
const INLINE = new Set(["prepressNotes", "pressNotes", "binderyNotes", "invoiceInstructions", "generalNotes", "vendorInfo"]);
const red = (t: any) => ({ ...(isRed(String(t || "")) ? { color: "#d00000" } : {}), ...(isBig(String(t || "")) ? { fontSize: 16 } : {}) });

export default function PrintJobTicketPage() {
  const { id: jobId } = useParams<{ id: string }>();
  const [job, setJob] = useState<any>(null);
  const [qr, setQr] = useState<any>(null);
  const [pos, setPos] = useState<any[]>([]); // outside POs print in Vendor Information, like FileMaker (Carrie 12/1)
  useEffect(() => { fetch(`/api/purchase-orders?jobId=${jobId}`).then((r) => r.json()).then((x) => setPos((x.purchaseOrders || []).filter((p: any) => p.status !== "cancelled"))).catch(() => {}); }, [jobId]);
  const [loading, setLoading] = useState(true);
  // Edit right on this screen (Carrie 12/3/26): she checks the whole ticket here before printing
  // and was going back to the job page for every change. "Edit this ticket" turns the boxes
  // into fields; each one saves when you leave it. Printing always prints the clean ticket.
  const [edit, setEdit] = useState(false);
  // Shipping logins without edit rights (Caden) get this clean ticket only (Shayla 12/7/26).
  const [viewOnly, setViewOnly] = useState(false);
  useEffect(() => { fetch("/api/auth/session").then((r) => r.json()).then((d) => setViewOnly(!!d.user?.ticketViewOnly)).catch(() => {}); }, []);
  const [people, setPeople] = useState<{ name: string; role: string }[]>([]); // for the CSR and Sales boxes
  useEffect(() => { if (edit && !people.length) fetch("/api/users?ticket=1").then((r) => r.json()).then((x) => setPeople(x.users || [])).catch(() => {}); }, [edit, people.length]);
  const [status, setStatus] = useState("");
  // Undo (Carrie 12/8/26): every change made on this screen is remembered with what it replaced,
  // so a box deleted or changed by accident can be put back, one step at a time.
  type Step = { line?: string; kind?: "lineItem" | "pressRun"; before: Record<string, unknown> };
  const [steps, setSteps] = useState<Step[]>([]);
  const [undoN, setUndoN] = useState(0); // remounts the text boxes so they show the restored words
  useEffect(() => {
    const off = () => flushSync(() => setEdit(false));
    window.addEventListener("beforeprint", off);
    return () => window.removeEventListener("beforeprint", off);
  }, []);
  // ?copies=3: Kelsey prints three (two for Darrin, one of those for paper ordering, one for entering the job).
  const [copies, setCopies] = useState(1);
  useEffect(() => { const c = Number(new URLSearchParams(window.location.search).get("copies")); if (c > 1 && c <= 5) setCopies(c); }, []);
  // A crowded ticket shrinks to fit one 11 x 17 sheet so the tear-offs stay on it (like FileMaker crams it).
  const sheetRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1.15);
  useEffect(() => {
    const el = sheetRef.current; if (!el) return;
    const t = setTimeout(() => { const h = el.scrollHeight; const room = 16.4 * 96; setFit(Math.max(0.6, Math.min(1.15, room / Math.max(1, h)))); }, 300);
    return () => clearTimeout(t);
  });
  useEffect(() => {
    fetch(`/api/jobs/${jobId}`).then((r) => r.json()).then((x) => { if (x.job) { setJob(x.job); setQr(x.quoteRequest || null); } }).catch(() => {}).finally(() => setLoading(false));
  }, [jobId]);
  if (loading) return <div style={{ display: "flex", justifyContent: "center", padding: 60 }}><Loader2 className="h-8 w-8 animate-spin" /></div>;
  if (!job) return <div style={{ padding: 40, fontFamily: "Arial" }}>Job not found</div>;

  const co = job.order?.company || {};
  // Address and phone: what was typed on this ticket, else the customer's record (Carrie 12/16/26).
  const tcust: Record<string, string> = job.ticketCustomer && typeof job.ticketCustomer === "object" ? job.ticketCustomer : {};
  const cust = (k: string): string => tcust[k] ?? (k === "fax" ? "" : co[k] || "");
  const tf: Record<string, string> = job.ticketFormat && typeof job.ticketFormat === "object" ? job.ticketFormat : {};
  /** A box's words with the look Carrie gave them on the ticket. */
  const F = (key: string, text: any) => { const t = text == null ? "" : String(text); return tf[key] ? <Rich text={lookFor(tf[key], t)} /> : t; };
  const saveLook = (key: string, markup: string | null) => {
    const next = { ...tf };
    if (markup) next[key] = markup; else delete next[key];
    save({ ticketFormat: next });
  };

  const save = async (patch: Record<string, unknown>, undoing = false) => {
    if (!undoing) {
      const before: Record<string, unknown> = {};
      for (const k of Object.keys(patch)) before[k] = k === "customerNumber" ? job.order?.company?.customerNumber ?? null : k === "csrName" ? job.csr?.name ?? "" : k === "salesRepName" ? job.salesRep?.name ?? "" : k === "upText" ? upShown(job) : job[k] ?? null;
      setSteps((s) => [...s.slice(-49), { before }]);
    }
    setJob((j: any) => {
      const next = { ...j, ...patch };
      if (patch.customerNumber !== undefined && j.order?.company) next.order = { ...j.order, company: { ...j.order.company, customerNumber: patch.customerNumber } };
      if (patch.csrName !== undefined) next.csr = patch.csrName ? { name: patch.csrName } : null;
      if (patch.salesRepName !== undefined) next.salesRep = patch.salesRepName ? { name: patch.salesRepName } : null;
      return next;
    });
    setStatus("Saving...");
    try {
      const r = await fetch(`/api/jobs/${jobId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
      const x = await r.json().catch(() => ({}));
      setStatus(r.ok ? "Saved" : x.error || "That change did not save. Check your connection and try again.");
      // A job # that's blank or taken goes back to what it was.
      if (!r.ok && patch.jobNumber !== undefined) { setJob((j: any) => ({ ...j, jobNumber: job.jobNumber })); setSteps((s) => s.slice(0, -1)); setUndoN((n) => n + 1); }
    } catch { setStatus("That change did not save. Check your connection and try again."); }
  };
  const edStyle: React.CSSProperties = { width: "100%", boxSizing: "border-box", font: "inherit", fontWeight: 700, background: "#fff7c2", border: "1px solid #c99700", borderRadius: 2, padding: "0 2px", margin: 0, minHeight: 15, color: "#000", textTransform: "none" };
  type XO = { kind?: "text" | "int" | "date" | "area"; rows?: number; raw?: any; style?: React.CSSProperties; onSave?: (v: string) => void; label?: string; rich?: boolean };
  /** In edit mode an input for this field; otherwise what the ticket prints. */
  const X = (field: string, shown: React.ReactNode, o: XO = {}): React.ReactNode => {
    const shownText = typeof shown === "string" || typeof shown === "number" ? String(shown) : "";
    if (!edit) return (typeof shown === "string" || typeof shown === "number") && !o.rich && !INLINE.has(field) ? F(field, shown) : shown;
    const raw = o.raw !== undefined ? o.raw : job[field];
    const val = o.kind === "date" ? (raw ? new Date(raw).toISOString().slice(0, 10) : "") : raw == null ? "" : String(raw);
    const done = (v: string) => { if (v === val) return; if (o.onSave) o.onSave(v); else save({ [field]: o.kind === "int" ? v.replace(/[^0-9]/g, "") : v }); };
    const label = o.label || field;
    // Every ticket box takes formatting: select words, right-click, size / style / color (Carrie 12/7/26).
    const inline = o.rich || (o.kind === "area" && INLINE.has(field));
    if (!inline) {
      if (o.kind === "int" || o.kind === "date") {
        const look = wholeLook(tf[field]);
        return <StyledInput key={`${field}:${val}`} look={look} onLook={(l) => saveLook(field, l ? runsToLine([{ ...l, text: shownText || "X" }]) : null)} className="ed" type={o.kind === "date" ? "date" : "text"} inputMode={o.kind === "int" ? "numeric" : undefined} defaultValue={val} aria-label={label} style={{ ...edStyle, ...o.style }} onBlur={(e) => done(e.target.value)} />;
      }
      const area = o.kind === "area";
      return <RichTextBox key={`${field}:${undoN}`} value={lookFor(tf[field], val)} singleLine={!area} rows={area ? o.rows || Math.max(3, val.split("\n").length) : 1} label={label} className="ed" style={{ ...edStyle, display: "block", ...o.style }}
        onSave={(v) => { const plain = stripRich(v); const look = hasRich(v) ? v : null; if ((look || null) !== (tf[field] || null) && (look || tf[field])) saveLook(field, look); done(plain); }} />;
    }
    if (o.kind === "area" || o.rich) return <RichTextBox key={`${field}:${undoN}`} value={val} onSave={done} singleLine={o.kind !== "area"} rows={o.kind === "area" ? o.rows || Math.max(3, val.split("\n").length) : 1} label={label} className="ed" style={{ ...edStyle, display: "block", ...o.style }} />;
    return <input key={`${field}:${val}`} className="ed" type={o.kind === "date" ? "date" : "text"} inputMode={o.kind === "int" ? "numeric" : undefined} defaultValue={val} aria-label={label} style={{ ...edStyle, ...o.style }} onBlur={(e) => done(e.target.value)} />;
  };
  // Press on the ticket: the same choices as the job page (CSR writes Komori or Digital; Darrin picks the exact press).
  const pressPick = (cur: string, onPick: (v: string) => void, label: string) => {
    const opts: [string, string][] = [["", "-"], ["KOM", "KOM"], ["DIG", "DIG"], ["SeCap", "SeCap"], ["Inserter", "Inserter"], ["Ltr Press", "Ltr Press"]];
    if (cur && !opts.some(([v]) => v === cur)) opts.push([cur, pressName(cur) === cur ? cur : `${pressName(cur)} (${cur})`]);
    return <select key={`${label}:${cur}:${undoN}`} className="ed" aria-label={label} defaultValue={cur} onChange={(e) => onPick(e.target.value)} style={{ ...edStyle, padding: 0 }}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
  };
  /** In edit mode a box or radio becomes clickable. */
  const tog = (field: string, next?: unknown) => (edit ? { onClick: () => save({ [field]: next !== undefined ? next : !job[field] }), role: "button", title: "Click to change" } : {});
  const tc = edit ? " tg" : "";
  const nums = (v: string) => (v.match(/[\d.]+/g) || []).map(Number);
  const hasLines = (job.lineItems || []).length > 0;
  const hasRuns = (job.pressRuns || []).length > 0;
  const stockBase = (): any[] => (Array.isArray(job.stockLines) && job.stockLines.length ? job.stockLines.map((r: any) => ({ ...r })) : job.stockDescription ? [{ size: job.runningSize || "", qty: "", description: job.stockDescription, detail: "" }] : []);
  const saveStock = (i: number, key: string, v: string) => {
    const rows = stockBase();
    while (rows.length <= i) rows.push({ size: "", qty: "", description: "", detail: "" });
    rows[i] = { ...rows[i], [key]: v };
    while (rows.length && !["size", "qty", "description", "detail"].some((k) => String(rows[rows.length - 1][k] || "").trim())) rows.pop();
    save({ stockLines: rows });
  };
  const undo = async () => {
    const last = steps[steps.length - 1];
    if (!last) return;
    setSteps((s) => s.slice(0, -1));
    if (last.line) await saveLine(last.line, last.before, true, last.kind || "lineItem"); else await save(last.before, true);
    setUndoN((n) => n + 1);
    setStatus("Undone");
  };
  const saveBind = (k: string, v: string) => save({ binderyValues: { ...(job.binderyValues || {}), [k]: v }, ...(k === "other" ? { binderyOther: v ? "true" : null } : {}) });
  // "Other" is its words; ticked with no words yet is saved as "true" (same as the job page).
  const togOther = () => save(bOn("other", "") ? { binderyOther: null, binderyValues: { ...(job.binderyValues || {}), other: "" } } : { binderyOther: "true" });
  const custBox = (k: string, label: string) => X(`cust-${k}`, cust(k), { raw: cust(k), label, onSave: (v) => save({ ticketCustomer: { ...tcust, [k]: v } }) });
  const pickPerson = (field: "csrName" | "salesRepName", cur: string, roles: string[], label: string) => {
    const names = [...new Set([cur, ...people.filter((p) => roles.includes(p.role)).map((p) => p.name)].filter(Boolean))];
    return <select key={`${field}:${cur}:${undoN}`} className="ed" aria-label={label} defaultValue={cur} onChange={(e) => save({ [field]: e.target.value })} style={{ ...edStyle, padding: 0, fontSize: 11 }}><option value="">-</option>{names.map((n) => <option key={n} value={n}>{n}</option>)}</select>;
  };
  // Versions (A, B...) edited on the ticket too (Carrie 12/8/26: a reorder with two names had
  // its quantity, description and ink locked here).
  // Also press rows (Carrie 12/8/26: press and X / X editable on the ticket).
  const saveLine = async (id: string, patch: Record<string, unknown>, undoing = false, kind: "lineItem" | "pressRun" = "lineItem") => {
    const list = kind === "pressRun" ? "pressRuns" : "lineItems";
    if (!undoing) {
      const cur = (job[list] || []).find((x: any) => x.id === id) || {};
      const before: Record<string, unknown> = {};
      for (const k of Object.keys(patch)) before[k] = k === "upText" ? upShown(cur) : cur[k] ?? null;
      setSteps((s) => [...s.slice(-49), { line: id, kind, before }]);
    }
    setJob((j: any) => ({ ...j, [list]: (j[list] || []).map((x: any) => (x.id === id ? { ...x, ...patch } : x)) }));
    setStatus("Saving...");
    try {
      for (const [field, value] of Object.entries(patch)) {
        const r = await fetch(`/api/jobs/${jobId}/lines`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: kind, itemId: id, field, value }) });
        if (!r.ok) { setStatus("That change did not save. Check your connection and try again."); return; }
      }
      setStatus("Saved");
    } catch { setStatus("That change did not save. Check your connection and try again."); }
  };
  // Clicking any box on the ticket starts editing and puts the cursor there (Carrie 12/16/26: the ticket looked locked).
  const startEdit = (e: React.MouseEvent) => {
    if (edit || viewOnly || window.getSelection()?.toString()) return;
    const at = e.target as HTMLElement;
    const cells = [at.closest<HTMLElement>(".dot, .v"), at.closest<HTMLElement>("td")];
    flushSync(() => { setEdit(true); setStatus(""); });
    for (const c of cells) { const box = c?.isConnected ? c.querySelector<HTMLElement>(".ed") : null; if (box) { box.focus(); break; } }
  };
  const cod = job.paymentTerms === "cod";
  const ink = (f: any, b: any, v: any) => (/\d\s*\/\s*\d/.test(String(f || "")) && !b ? `${f}${v ? ` -${v}` : ""}` : f || b || v ? `${f || ""} / ${b || ""}${v ? ` -${v}` : ""}` : "");
  // Job description rows
  const lines: any[] = (job.lineItems || []).length
    ? job.lineItems.map((li: any) => ({
        qty: li.quantity, desc: [li.description, li.productCode, li.batchNumber ? `#${li.batchNumber}` : "", li.poNumber ? `PO ${li.poNumber}` : ""].filter(Boolean).join(" "),
        flat: li.flatSize ? li.flatSize.replace(/x/i, " X ") : "", fin: size(li.finishedWidth, li.finishedHeight), ink: li.inkSpec || ink(job.inkFront, job.inkBack, job.varnish),
      }))
    : [{ qty: job.quantity, desc: job.description || job.name, flat: size(job.flatSizeWidth, job.flatSizeHeight), fin: size(job.finishedWidth, job.finishedHeight), ink: ink(job.inkFront, job.inkBack, job.varnish) }];
  const own = (i: number) => i === 0 && !hasLines; // row 1 shows the job's own fields (formatted on the ticket)
  const descRows = [...lines, ...Array(Math.max(0, 6 - lines.length)).fill(null)];
  // Proofs box
  const proofs = lookFor(tf.proofsNote, job.proofsNote || "").split(/\r?\n/).filter((l) => stripRich(l).trim());
  if (!proofs.length) { proofs.push("PDF"); if (job.hardProof === "customer" || job.hardProof === "internal") proofs.push("Hard proof"); }
  const notes = job.prepressNotes || "";
  // Stock: 4 slots of 2 lines each
  const stockRaw: any[] = (Array.isArray(job.stockLines) && job.stockLines.length ? job.stockLines : job.stockDescription ? [{ size: job.runningSize || "", qty: "", description: job.stockDescription, detail: "" }] : [])
    // "# out" of the parent sheet prints with the stock, like FileMaker's "(4 OUT)" (Carrie 12/1).
    .map((r: any) => { const o = r.description ? stockOut(r, job.runningSize) : ""; return o ? { ...r, description: `${r.description} (${o} OUT)` } : r; });
  const stock = [...stockRaw.slice(0, 10), ...Array(Math.max(0, 4 - stockRaw.length)).fill(null)];
  // Vendor Information: what the CSR typed, plus purchases that name a vendor (not the auto-made checklist rows).
  // A line already on one of the POs above prints once, as the PO (Kelsey 12/15/26).
  const onPo = new Set(pos.map((p: any) => p.id));
  const vendor = [job.vendorInfo, ...pos.map((p: any) => `${p.vendor} - ${(p.lines || []).map((l: any) => String(l.description || "").split("\n")[0].trim()).filter(Boolean).join("; ")}  P.O. ${p.poNumber}  $${Number(p.totalAmount || 0).toFixed(2)}`), ...(job.purchases || []).filter((p: any) => p.vendor && !onPo.has(p.purchaseOrderId)).map((p: any) => [p.description, p.vendor].filter(Boolean).join(" - "))].filter(Boolean);
  // Press runs (or one row from the job's press fields)
  const jobXX = job.inkColors || xx(job.inkFront, job.inkBack);
  const runs: any[] = (job.pressRuns || []).length ? job.pressRuns : (job.pressAssignment || job.runningSize || job.imposition || job.inkColors) ? [{
    press: job.pressAssignment, formNumber: job.pressFormat || "1", finishCount: job.finalPressCount, makeReady: job.makeReadyCount, runningSize: job.runningSize,
    imposition: job.imposition, numberUp: job.numberUp, upText: job.upText, inkSpec: jobXX, firstPassCount: job.firstPassCount, finalPressCount: null, pressmanInitials: job.pressmanInitials,
  }] : [];
  const P = (i: number, key: string, text: any) => (i === 0 && !hasRuns ? F(key, text) : text); // row 1 = the job's own press fields
  const pressRows = [...runs, ...Array(Math.max(0, 12 - runs.length)).fill(null)];
  // Bindery checklist with text lines
  const bv: Record<string, string> = { ...(job.binderyValues || {}) };
  if (!bv.other && job.binderyOther && job.binderyOther !== "true") bv.other = job.binderyOther;
  const bOn = (k: string, col: string) => !!bv[k] || (col ? !!job[col] : !!job.binderyOther);
  const binderyShort = BINDERY.filter(([k, , c]) => bOn(k, c)).map(([k, l]) => `${l}${bv[k] ? ` ${bv[k]}` : ""}`).join(", ");
  const samples = job.samplesQty || (job.samplesRequired ? "" : null);
  const first = runs[0];
  const deliveryTo = lookFor(tf.deliveryTo, job.deliveryTo || "").split(/\r?\n/);
  const csr = job.csr?.name?.split(" ")[0] || "";
  const sales = job.salesRep?.name?.split(" ")[0] || job.repName || "";

  const sheet = (
    <>
      {/* ── Header ── */}
      <table><tbody><tr>
        <td style={{ width: "62%", verticalAlign: "top", paddingTop: 4 }}>
          <div><span className="l">Job Ticket #</span> <span className="v" style={{ fontSize: 16, minWidth: 80 }}>{edit ? X("jobNumber", "", { style: { width: 96 }, label: "Job number", onSave: (v) => save({ jobNumber: v.trim().toUpperCase() }) }) : job.jobNumber}</span>{(job.isTest || /^QA-/i.test(job.jobNumber || "")) && <span style={{ marginLeft: 6, background: "#fde047", border: "1.5px solid #000", fontWeight: 900, fontSize: 13, padding: "0 6px" }}>TEST</span>}
            <span className="l" style={{ marginLeft: 10 }}>Last Job #</span> <span className="v" style={{ minWidth: 60 }}>{X("lastJobNumber", job.lastJobNumber || "", { style: { width: 70 }, label: "Last job number" })}</span>
            <span className="l" style={{ marginLeft: 10 }}>Rep job #</span> <span style={{ display: "inline-block", border: "1px solid #999", minWidth: 70, height: 16, verticalAlign: "bottom", fontWeight: 700, paddingLeft: 3 }}>{X("repJobNumber", job.repJobNumber || "", { style: { width: 66 }, label: "Rep job number" })}</span></div>
          <div style={{ marginTop: 5, fontSize: 11, whiteSpace: "nowrap" }}>{JOB_TYPES.map(([k, l], i) => <span key={k}><span className={`rd ${(job.jobType || "NEW_ORDER") === k ? "on" : ""}${tc}`} style={i === 0 ? { marginLeft: 4 } : { marginLeft: 7 }} {...tog("jobType", k)} />{l}</span>)}</div>
        </td>
        <td style={{ width: "19%", verticalAlign: "top", textAlign: "center" }}>
          <table><tbody><tr><td className="l" style={{ textAlign: "center" }}>ENTERED</td><td className="l" style={{ textAlign: "center" }}>PROOF DATE</td></tr>
            <tr><td style={{ border: "1px solid #999", height: 18, fontWeight: 700, fontSize: 13, textAlign: "center" }}>{X("enteredDate", d(job.enteredDate || job.createdAt), { kind: "date", raw: job.enteredDate || job.createdAt, style: { fontSize: 10 }, label: "Entered date" })}</td><td style={{ border: "1px solid #999", fontWeight: 700, fontSize: 13, textAlign: "center" }}>{X("proofDate", d(job.proofDate), { kind: "date", style: { fontSize: 10 }, label: "Proof date" })}</td></tr></tbody></table>
        </td>
        <td style={{ width: "19%", verticalAlign: "top", border: "1px solid #999", padding: 3 }}>
          <div style={{ textAlign: "right" }}><span className="l">DUE</span> <span className="v" style={{ minWidth: 70 }}>{X("dueDate", d(job.dueDate), { kind: "date", style: { width: 118 }, label: "Due date" })}</span></div>
          <div style={{ textAlign: "right" }}><span className="l">TIME</span> <span className="v" style={{ minWidth: 70 }}>{X("dueTime", job.dueTime || "", { style: { width: 90 }, label: "Due time" })}</span></div>
          <table style={{ marginTop: 2 }}><tbody><tr><td className="l" style={{ fontSize: 9 }}>PARTIAL QTY</td><td className="l" style={{ fontSize: 9 }}>PARTIAL Due</td></tr>
            <tr><td style={{ border: "1px solid #999", height: 16, fontWeight: 700, fontSize: 11 }}>{X("partialQty", num(job.partialQty), { kind: "int", label: "Partial quantity" })}</td><td style={{ border: "1px solid #999", fontWeight: 700, fontSize: 11 }}>{X("partialDue", d(job.partialDue), { kind: "date", style: { fontSize: 10 }, label: "Partial due" })}</td></tr></tbody></table>
        </td>
      </tr></tbody></table>

      {/* ── Customer ── */}
      <table style={{ marginTop: 2 }}><tbody>
        <tr>
          <td style={{ width: "46%" }}><div style={{ display: "flex" }}><span className="l" style={{ width: 52 }}>Customer</span><div className="dot" style={{ flex: 1 }}>{co.name}</div></div></td>
          <td style={{ width: "27%" }}><div style={{ display: "flex" }}><span className="l" style={{ width: 42 }}>Contact</span><div className="dot" style={{ flex: 1 }}>{X("contactName", job.contactName || "", { label: "Contact" })}</div></div></td>
          <td rowSpan={4} style={{ width: "27%", verticalAlign: "top", paddingLeft: 6 }}>
            <div style={{ display: "flex", gap: 6 }}>
              <div style={{ flex: 1 }}><span className="l">Estimate No.</span><div className="dot">{X("estimateNumber", job.estimateNumber || "", { label: "Estimate number" })}</div>
                <span className="l">Customer #</span><div className="dot">{X("customerNumber", co.customerNumber || "", { raw: co.customerNumber || "", label: "Customer number" })}</div></div>
              <div style={{ background: "#d9d9d9", padding: 3, width: 120 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 3 }}><span className="l" style={{ fontWeight: 700, width: 32 }}>CSR</span><div style={{ background: "#fff", flex: 1, fontWeight: 700, fontSize: 13, padding: "1px 3px", textTransform: "uppercase" }}>{edit ? pickPerson("csrName", job.csr?.name || "", ["CSR", "ADMIN", "OWNER", "GM"], "CSR") : csr}</div></div>
                <div style={{ display: "flex", alignItems: "center", gap: 3, marginTop: 3 }}><span className="l" style={{ fontWeight: 700, width: 32 }}>Sales</span><div style={{ background: "#fff", flex: 1, fontWeight: 700, fontSize: 13, padding: "1px 3px", textTransform: "uppercase" }}>{edit ? pickPerson("salesRepName", job.salesRep?.name || job.repName || "", ["SALES_REP", "SALES_MANAGER", "OWNER", "GM"], "Sales rep") : sales}</div></div>
              </div>
            </div>
            <div style={{ display: "flex", gap: 4, marginTop: 2 }}><span className="l">Customer P.O.</span><div className="dot" style={{ flex: 1 }}>{X("customerPO", job.customerPO || "", { label: "Customer PO" })}</div></div>
          </td>
        </tr>
        <tr>
          <td><div style={{ display: "flex" }}><span className="l" style={{ width: 52 }}>Address</span><div className="dot" style={{ flex: 1 }}>{custBox("address", "Address")}</div></div></td>
          <td><div style={{ display: "flex" }}><span className="l" style={{ width: 42 }}>Phone</span><div className="dot" style={{ flex: 1 }}>{custBox("phone", "Phone")}</div></div></td>
        </tr>
        <tr>
          <td><div style={{ display: "flex", gap: 4 }}><span className="l" style={{ width: 48, textAlign: "right" }}>City</span><div className="dot" style={{ flex: 2 }}>{custBox("city", "City")}</div><span className="l">State</span><div className="dot" style={{ width: 28 }}>{custBox("state", "State")}</div><span className="l">Zip</span><div className="dot" style={{ width: 52 }}>{custBox("zip", "Zip")}</div></div></td>
          <td><div style={{ display: "flex" }}><span className="l" style={{ width: 42 }}>Fax</span><div className="dot" style={{ flex: 1 }}>{custBox("fax", "Fax")}</div></div></td>
        </tr>
        <tr>
          <td colSpan={2} style={{ fontSize: 12 }}><span className="l"># Pages</span> <span className="v" style={{ minWidth: 34 }}>{X("numPages", job.numPages || "", { kind: "int", style: { width: 44 }, label: "Number of pages" })}</span>
            <span className={`rd ${job.softCover ? "on" : ""}${tc}`} {...tog("softCover")} />Self Cover<span className={`rd ${job.plusCover ? "on" : ""}${tc}`} {...tog("plusCover")} />Plus Cover
            <span className="l" style={{ marginLeft: 24 }}>Bleeds</span><span className={`rd ${job.hasBleeds ? "on" : ""}${tc}`} {...tog("hasBleeds", true)} />Yes<span className={`rd ${!job.hasBleeds ? "on" : ""}${tc}`} {...tog("hasBleeds", false)} />No</td>
        </tr>
        <tr><td colSpan={3}><div style={{ display: "flex" }}><span className="l" style={{ width: 52 }}>Job Title</span><div className="dot" style={{ width: "62%", fontSize: 13 }}>{X("name", job.name, { label: "Job title" })}</div></div></td></tr>
      </tbody></table>

      {/* ── Job description rows ── */}
      <table style={{ marginTop: 6 }}>
        <colgroup><col style={{ width: "7%" }} /><col style={{ width: "35%" }} /><col style={{ width: "12%" }} /><col style={{ width: "13%" }} /><col style={{ width: "17%" }} /><col style={{ width: "16%" }} /></colgroup>
        <tbody>
          <tr>
            <td className="hd" style={{ textAlign: "left" }}>Quantity</td><td className="hd" style={{ textAlign: "left" }}>Job Description</td>
            <td className="hd" style={{ fontSize: 13 }}>Flat Size</td><td className="hd"><span style={{ fontSize: 9 }}>Finished Size</span><br /><span style={{ fontSize: 10 }}>Width&nbsp;&nbsp;&nbsp;&nbsp;Height</span></td>
            <td className="hd" style={{ textAlign: "left" }}>X / X &nbsp; Ink &nbsp;- Varnish</td>
            <td style={{ background: "#fff", verticalAlign: "middle" }}><span style={{ border: "1px solid #999", display: "block", padding: "1px 4px", fontSize: 13, whiteSpace: "nowrap" }}><span className={`box${tc}`} {...tog("pressCheck")}>{job.pressCheck ? "X" : ""}</span>Press Check</span></td>
          </tr>
          {descRows.map((r, i) => (
            <tr key={i} className="g">
              {edit && i === 0 && !hasLines ? <>
                <td style={{ textAlign: "center" }}>{X("quantity", "", { kind: "int", label: "Quantity" })}</td>
                <td style={{ whiteSpace: "normal", height: "auto" }}>{X("description", "", { raw: job.description || job.name || "", label: "Job description" })}</td>
                <td>{X("flat", "", { raw: size(job.flatSizeWidth, job.flatSizeHeight), label: "Flat size, width X height", onSave: (v) => { const n = nums(v); save({ flatSizeWidth: n[0] ?? "", flatSizeHeight: n[1] ?? "" }); } })}</td>
                <td>{X("fin", "", { raw: size(job.finishedWidth, job.finishedHeight), label: "Finished size, width X height", onSave: (v) => { const n = nums(v); save({ finishedWidth: n[0] ?? "", finishedHeight: n[1] ?? "" }); } })}</td>
                <td>{X("inkFront", "", { label: "Ink" })}</td><td style={{ background: "#fff" }} />
              </> : edit && hasLines && i < job.lineItems.length ? (() => {
                const li = job.lineItems[i];
                const v = `version ${String.fromCharCode(65 + (i % 26))}`;
                return <>
                  <td style={{ textAlign: "center" }}>{X(`li${i}-qty`, "", { kind: "int", raw: li.quantity ?? "", label: `Quantity, ${v}`, onSave: (x) => { const n = parseInt(x.replace(/[^0-9]/g, ""), 10); if (Number.isFinite(n)) saveLine(li.id, { quantity: n }); } })}</td>
                  <td style={{ whiteSpace: "normal", height: "auto" }}>{X(`li${i}-desc`, "", { raw: li.description || "", label: `Description, ${v}`, onSave: (x) => saveLine(li.id, { description: x.trim() }) })}</td>
                  <td>{X(`li${i}-flat`, "", { raw: li.flatSize || "", label: `Flat size, ${v}`, onSave: (x) => saveLine(li.id, { flatSize: x.trim() }) })}</td>
                  <td>{X(`li${i}-fin`, "", { raw: size(li.finishedWidth, li.finishedHeight), label: `Finished size, ${v}`, onSave: (x) => { const n = nums(x); saveLine(li.id, { finishedWidth: n[0] ?? null, finishedHeight: n[1] ?? null }); } })}</td>
                  <td>{X(`li${i}-ink`, "", { raw: li.inkSpec || r?.ink || "", label: `Ink, ${v}`, onSave: (x) => saveLine(li.id, { inkSpec: x.trim() }) })}</td><td style={{ background: "#fff" }} />
                </>;
              })() : <>
              <td style={{ textAlign: "center" }}>{r ? (own(i) ? F("quantity", num(r.qty)) : num(r.qty)) : ""}</td><td style={{ whiteSpace: "normal", height: "auto", wordBreak: "break-word", ...red(r?.desc) }}><Rich text={own(i) ? lookFor(tf.description, r?.desc || "") : r?.desc} /></td>
              <td style={{ textAlign: "center" }}>{r?.flat ? (own(i) ? F("flat", r.flat) : r.flat) : "x"}</td><td style={{ textAlign: "center" }}>{r?.fin ? (own(i) ? F("fin", r.fin) : r.fin) : "X"}</td>
              <td>{r?.ink ? (own(i) ? F("inkFront", r.ink) : r.ink) : <span style={{ fontWeight: 400 }}>&nbsp;&nbsp;&nbsp;&nbsp;/&nbsp;&nbsp;-</span>}</td><td style={{ background: "#fff" }} />
              </>}
            </tr>
          ))}
        </tbody>
      </table>

      {/* ── Proofs / MAILS / DIE# / Blanket / notes ── */}
      <table style={{ marginTop: 6 }}><tbody><tr>
        <td style={{ width: "7%", verticalAlign: "top" }}><div className="l">Proofs</div>{edit ? X("proofsNote", "", { kind: "area", rows: 3, style: { fontSize: 11 }, label: "Proofs" }) : [0, 1, 2].map((i) => <div key={i} className="dot" style={{ fontSize: 11 }}><Rich text={proofs[i] || ""} /></div>)}</td>
        <td style={{ width: "19%", verticalAlign: "top", background: "#ececec", padding: 2 }}>
          <table><tbody>
            <tr><td className="l" style={{ fontSize: 8, textAlign: "center" }}>MAILS</td><td className="l" style={{ fontSize: 8, textAlign: "center" }}>QTY</td><td className="l" style={{ fontSize: 8, textAlign: "center" }}>Drop CITY</td></tr>
            <tr>{([["mailDate", job.mailDate, "Mail date"], ["mailQty", num(job.mailQty), "Mail quantity"], ["mailDropCity", job.mailDropCity, "Drop city"]] as [string, any, string][]).map(([f, v, lab], i) => <td key={i} style={{ background: "#fff", border: "1px solid #999", height: 16, fontSize: 10, fontWeight: 700 }}>{X(f, v || "", { kind: f === "mailQty" ? "int" : "text", label: lab })}</td>)}</tr>
            <tr><td className="l" style={{ fontSize: 9 }}>Weight</td><td colSpan={2} style={{ background: "#fff", border: "1px solid #999", height: 16, fontSize: 10, fontWeight: 700 }}>{X("mailWeight", job.mailWeight || "", { label: "Mail weight" })}</td></tr>
            <tr><td className="l" style={{ fontSize: 9 }}>Postage</td><td colSpan={2} style={{ background: "#fff", border: "1px solid #999", height: 16, fontSize: 10, fontWeight: 700 }}>{X("mailPostage", job.mailPostage || "", { label: "Postage" })}</td></tr>
          </tbody></table>
        </td>
        <td style={{ width: "10%", verticalAlign: "top", padding: "0 3px" }}>
          <div style={{ display: "flex", border: "1px solid #999", height: 32 }}><span className="vt l" style={{ fontWeight: 700, fontSize: 9, borderLeft: "1px solid #999", padding: "0 1px" }}>DIE#</span><span style={{ fontWeight: 700, fontSize: 12, padding: 2, flex: 1 }}>{X("dieNumber", job.dieNumber || "", { kind: "area", rows: 2, style: { fontSize: 11, minHeight: 26 }, label: "Die number" })}</span></div>
          <div style={{ border: "1px solid #999", marginTop: 2, height: 30, fontSize: 12, fontWeight: 700, padding: 2 }}><div className="l" style={{ fontSize: 8, textAlign: "center" }}>Blanket No.</div>{X("blanketNumber", job.blanketNumber || "", { label: "Blanket number" })}</div>
        </td>
        <td style={{ verticalAlign: "top" }}>{X("prepressNotes", <Lines text={notes} min={4} />, { kind: "area", rows: 4, label: "Pre-press notes" })}</td>
      </tr></tbody></table>

      {/* ── Stock / AA Charges / Vendor Information ── */}
      <table style={{ marginTop: 6 }}>
        <colgroup><col style={{ width: "11%" }} /><col style={{ width: "10%" }} /><col style={{ width: "36%" }} /><col style={{ width: "11%" }} /><col style={{ width: "32%" }} /></colgroup>
        <tbody>
          <tr>
            <td className="hd" style={{ fontSize: 12 }}>Size</td><td className="hd" style={{ fontSize: 12 }}>Quantity</td>
            <td className="hd" style={{ textAlign: "left", fontSize: 12 }}>Stock Description <b style={{ color: "#1d39a6", fontSize: 15 }}>FSC:</b> <span style={{ display: "inline-block", background: "#fff", width: "45%", height: 14, verticalAlign: "middle", fontWeight: 700, paddingLeft: 3 }}>{job.fscCertified ? "YES" : ""}</span>{edit && <button type="button" className="noprint" onClick={() => save({ fscCertified: !job.fscCertified })} style={{ marginLeft: 4, fontSize: 9, border: "1px solid #c99700", background: "#fff7c2", cursor: "pointer" }}>{job.fscCertified ? "Clear FSC" : "Mark FSC"}</button>}</td>
            <td className="hd" style={{ fontSize: 12 }}>AA Charges{job.aaCharges ? <><br /><b>${Number(job.aaCharges).toFixed(2)}</b></> : null}</td>
            <td className="hd" style={{ textAlign: "left", fontWeight: 700, fontSize: 12, background: "#fff", borderBottom: "1px solid #ccc" }}>Vendor Information</td>
          </tr>
          {stock.flatMap((s, i) => [0, 1].map((k) => {
            const row = i * 2 + k;
            return (
              <tr key={row} className="w">
                <td style={{ textAlign: "center" }}>{k === 0 ? X(`stock-size-${i}`, s?.size || "", { raw: stockBase()[i]?.size || "", label: `Stock ${i + 1} size`, onSave: (v) => saveStock(i, "size", v) }) : ""}</td>
                <td style={{ textAlign: "center" }}>{k === 0 ? X(`stock-qty-${i}`, num(s?.qty), { raw: stockBase()[i]?.qty || "", label: `Stock ${i + 1} quantity`, onSave: (v) => saveStock(i, "qty", v) }) : ""}</td>
                <td style={{ whiteSpace: "normal", height: "auto", wordBreak: "break-word", ...red(k === 0 ? s?.description : s?.detail) }}>{k === 0
                  ? X(`stock-desc-${i}`, <Rich text={s?.description} />, { rich: true, raw: stockBase()[i]?.description || "", label: `Stock ${i + 1} description`, onSave: (v) => saveStock(i, "description", v) })
                  : X(`stock-detail-${i}`, <Rich text={s?.detail} />, { rich: true, raw: stockBase()[i]?.detail || "", label: `Stock ${i + 1} second line`, onSave: (v) => saveStock(i, "detail", v) })}</td>
                <td style={{ background: "#ececec", fontSize: 10, fontWeight: 400, borderBottom: k === 1 ? "2px solid #fff" : undefined }}>{i < 4 ? (k === 0 ? "Date:" : "Time:") : ""}</td>
                {row === 0 && <td rowSpan={stock.length * 2} style={{ borderLeft: "1px solid #ccc", whiteSpace: "normal", verticalAlign: "top", fontSize: 11, padding: "2px 4px" }}>{edit && X("vendorInfo", "", { kind: "area", rows: 3, style: { fontSize: 11, marginBottom: 3 }, label: "Vendor information" })}{(edit ? vendor.slice(job.vendorInfo ? 1 : 0) : vendor).join("\n").split(/\r?\n/).map((l, x) => <div key={x} style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", ...red(l) }}><Rich text={l} /></div>)}</td>}
              </tr>
            );
          }))}
        </tbody>
      </table>

      {/* ── Press table + bindery checklist ── */}
      <table style={{ marginTop: 8 }}>
        <colgroup><col style={{ width: "8%" }} /><col style={{ width: "9%" }} /><col style={{ width: "7.5%" }} /><col style={{ width: "6.5%" }} /><col style={{ width: "10%" }} /><col style={{ width: "11%" }} /><col style={{ width: "6%" }} /><col style={{ width: "4.5%" }} /><col style={{ width: "7.5%" }} /><col style={{ width: "7.5%" }} /><col style={{ width: "6.5%" }} /><col style={{ width: "16%" }} /></colgroup>
        <tbody>
          <tr>
            {["Press", "Form# / Info", "Finish Count", "Make Ready", "Running Size", "Imposition", "# UP", "X / X", "First Pass Count", "Final Press Count", "Pressman Initials"].map((h) => <td key={h} className="hd" style={{ fontSize: h.length > 10 ? 9.5 : 11 }}>{h}</td>)}
            <td style={{ fontSize: 11, color: "#555", paddingLeft: 8, verticalAlign: "bottom" }}>Bindery Instructions</td>
          </tr>
          {pressRows.map((r, i) => (
            <tr key={i} className="w">
              {edit && i === 0 && !hasRuns ? <>
                <td>{pressPick(job.pressAssignment || "", (v) => save({ pressAssignment: v }), "Press")}</td><td>{X("pressFormat", "", { label: "Form number or info" })}</td>
                <td>{X("finalPressCount", "", { kind: "int", label: "Finish count" })}</td><td>{X("makeReadyCount", "", { kind: "int", label: "Make ready" })}</td>
                <td>{X("runningSize", "", { label: "Running size" })}</td><td>{X("imposition", "", { label: "Imposition" })}</td>
                <td>{X("numberUp", "", { raw: upShown(job), label: "Number up, or pages like 1-4", onSave: (v) => save({ upText: v.trim() }) })}</td><td>{X("inkColors", "", { raw: jobXX, label: "X / X ink colors, like 4/0" })}</td>
                <td>{X("firstPassCount", "", { kind: "int", label: "First pass count" })}</td><td /><td>{X("pressmanInitials", "", { label: "Pressman initials" })}</td>
              </> : edit && hasRuns && i < job.pressRuns.length ? (() => {
                const pr = job.pressRuns[i];
                const n = `press row ${i + 1}`;
                const t = (f: string, label: string, int = false) => X(`pr${i}-${f}`, "", { kind: int ? "int" : undefined, raw: pr[f] ?? "", label: `${label}, ${n}`, onSave: (v) => { if (int) { const x = parseInt(v.replace(/[^0-9]/g, ""), 10); saveLine(pr.id, { [f]: Number.isFinite(x) ? x : null }, false, "pressRun"); } else saveLine(pr.id, { [f]: v.trim() }, false, "pressRun"); } });
                return <>
                  <td>{pressPick(pr.press || "", (v) => saveLine(pr.id, { press: v }, false, "pressRun"), `Press, ${n}`)}</td><td>{t("formNumber", "Form number")}</td>
                  <td>{t("finishCount", "Finish count", true)}</td><td>{t("makeReady", "Make ready", true)}</td>
                  <td>{t("runningSize", "Running size")}</td><td>{t("imposition", "Imposition")}</td>
                  <td>{X(`pr${i}-numberUp`, "", { raw: upShown(pr), label: `Number up, or pages like 1-4, ${n}`, onSave: (v) => saveLine(pr.id, { upText: v.trim() }, false, "pressRun") })}</td><td>{t("inkSpec", "X / X ink colors")}</td>
                  <td>{t("firstPassCount", "First pass count", true)}</td><td>{t("finalPressCount", "Final press count", true)}</td><td>{t("pressmanInitials", "Pressman initials")}</td>
                </>;
              })() : <>
              <td style={{ textAlign: "center" }}>{r ? pressName(r.press) : ""}</td><td style={{ textAlign: "center" }}>{P(i, "pressFormat", r?.formNumber || "")}</td>
              <td style={{ textAlign: "center" }}>{r ? P(i, "finalPressCount", num(r.finishCount)) : ""}</td><td style={{ textAlign: "center" }}>{r ? P(i, "makeReadyCount", num(r.makeReady)) : ""}</td>
              <td style={{ textAlign: "center" }}>{P(i, "runningSize", r?.runningSize || "")}</td><td style={{ textAlign: "center" }}>{P(i, "imposition", r?.imposition || "")}</td>
              <td style={{ textAlign: "center" }}>{P(i, "numberUp", upShown(r))}</td><td style={{ textAlign: "center" }}>{r ? xx(r.inkSpec) : ""}</td>
              <td style={{ textAlign: "center" }}>{r ? P(i, "firstPassCount", num(r.firstPassCount)) : ""}</td><td style={{ textAlign: "center" }}>{r ? num(r.finalPressCount) : ""}</td><td style={{ textAlign: "center" }}>{P(i, "pressmanInitials", r?.pressmanInitials || "")}</td>
              </>}
              <td style={{ border: 0, paddingLeft: 8, fontWeight: 400 }}>{BINDERY[i] && (() => { const [k, l, c] = BINDERY[i]; return <span style={{ display: "flex", alignItems: "center" }}><span className={`box${tc}`} {...(c ? tog(c) : edit ? { onClick: togOther, role: "button", title: "Click to change" } : {})}>{bOn(k, c) ? "X" : ""}</span><span style={{ width: 46, fontSize: 11.5 }}>{l}</span><span style={{ flex: 1, borderBottom: "1px solid #000", fontWeight: 700, fontSize: 10, textDecoration: bv[k] && !edit ? "underline" : undefined, whiteSpace: "normal", wordBreak: "break-word", lineHeight: 1.1, ...red(bv[k]) }}>{X(`bind-${k}`, <Rich text={bv[k]} />, { rich: true, raw: (job.binderyValues || {})[k] || (k === "other" ? bv.other || "" : ""), label: `${l} instructions`, onSave: (v) => saveBind(k, v) })}</span></span>; })()}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* ── Press + Bindery instructions ── */}
      <table style={{ marginTop: 6 }}><tbody><tr>
        <td style={{ width: "48%", verticalAlign: "top" }}><div className="l" style={{ fontSize: 11 }}>Press Instructions</div>
          <div style={{ background: "#ffffc8", border: "1.5px solid #000", minHeight: 70 }}>{X("pressNotes", <Lines text={job.pressNotes} min={4} />, { kind: "area", rows: 4, label: "Press instructions" })}</div></td>
        <td style={{ verticalAlign: "top", paddingLeft: 4 }}><div className="l" style={{ fontSize: 11 }}>Bindery Instructions</div>
          {X("binderyNotes", <Lines text={job.binderyNotes} min={4} />, { kind: "area", rows: 4, label: "Bindery instructions" })}</td>
      </tr></tbody></table>

      {/* ── Samples / COD / Delivery ── */}
      <table style={{ marginTop: 6 }}><tbody><tr>
        <td style={{ width: "40%", verticalAlign: "top" }}>
          {samples !== null && <div style={{ fontFamily: "'Arial Black', Arial, sans-serif", fontWeight: 900, fontSize: 17, textAlign: "center", lineHeight: 1.2 }}>MUST PUT <span style={{ fontSize: 26, WebkitTextStroke: "1px #000", color: "#bbb" }}>{samples || "__"}</span> SAMPLES<br />IN THIS JOB TICKET</div>}
          {cod && <div style={{ color: "#e00000", fontWeight: 900, fontStyle: "italic", fontSize: 64, lineHeight: 1, marginTop: 2 }}>COD</div>}
          {/* Invoicing instructions print here, like FileMaker (Carrie 12/2). */}
          {(job.invoiceInstructions || edit) && <div style={{ marginTop: 4 }}>{edit && <div className="l">Invoicing instructions</div>}{X("invoiceInstructions", <Lines text={job.invoiceInstructions} lineStyle={{ fontSize: 11, minHeight: 14 }} />, { kind: "area", rows: 2, style: { fontSize: 11 }, label: "Invoicing instructions" })}</div>}
          <div style={{ marginTop: 4 }}>{edit && <div className="l">General notes</div>}{X("generalNotes", <Lines text={job.generalNotes} min={2} upper={false} lineStyle={{ fontSize: 10.5, minHeight: 14 }} />, { kind: "area", rows: 3, style: { fontSize: 10.5 }, label: "General notes" })}</div>
        </td>
        <td style={{ width: "21%", verticalAlign: "top", paddingLeft: 4 }}>
          <div style={{ display: "flex", fontSize: 10, color: "#555", textAlign: "center" }}><span style={{ width: "40%" }}>Delivery<br />QTY</span><span style={{ flex: 1, paddingTop: 11 }}>Packaging</span></div>
          <table><tbody>{[0, 1, 2, 3].map((i) => <tr key={i}><td style={{ background: "#ececec", borderBottom: "1px solid #fff", borderRight: "1px solid #000", height: 16, width: "40%", fontWeight: 700, fontSize: 11, textAlign: "center" }}>{i === 0 ? X("deliveryQty", num(job.deliveryQty), { kind: "int", label: "Delivery quantity" }) : ""}</td><td style={{ background: "#ececec", borderBottom: "1px solid #fff", fontWeight: 700, fontSize: 10 }}>{i === 0 ? X("deliveryPackaging", job.deliveryPackaging || "", { label: "Packaging" }) : ""}</td></tr>)}</tbody></table>
          <div style={{ fontWeight: 900, fontStyle: "italic", fontSize: 13, marginTop: 4 }}>SAMPLES CHECKED</div>
          <div style={{ background: "#d9d9d9", border: "1px solid #000", height: 26, fontSize: 9, padding: 2 }}>By: {job.samplesChecked ? <b style={{ fontSize: 12 }}>✓</b> : ""}</div>
        </td>
        <td style={{ verticalAlign: "top", paddingLeft: 6 }}>
          <div className="l" style={{ fontSize: 11 }}>Delivery To:</div>
          {edit ? X("deliveryTo", "", { kind: "area", rows: 6, label: "Delivery to" }) : [...deliveryTo, ...Array(Math.max(0, 6 - deliveryTo.length)).fill("")].map((l: string, i: number) => <div key={i} style={{ borderBottom: "1px solid #000", minHeight: 16, fontWeight: 700, fontSize: 12, textDecoration: l ? "underline" : undefined, whiteSpace: "pre-wrap", wordBreak: "break-word" }}><Rich text={l} /></div>)}
        </td>
      </tr>
      <tr><td colSpan={3} style={{ paddingTop: 4 }}><div style={{ display: "flex", gap: 6, alignItems: "flex-end" }}>
        <div className="dot" style={{ flex: 2 }} /><span className="l" style={{ fontSize: 11 }}>Samples To</span><div className="dot" style={{ flex: 3, textTransform: "uppercase" }}>{X("samplesTo", job.samplesTo || "", { label: "Samples to" })}</div>
        <span className="l" style={{ fontSize: 11 }}>QTY</span><div className="dot" style={{ width: 50 }}>{X("samplesQty", job.samplesQty || "", { kind: "int", label: "Samples quantity" })}</div>
        <span style={{ fontSize: 11 }}><span className="box">{cod ? "X" : ""}</span>COD</span></div></td></tr>
      </tbody></table>

      {/* ── Tear-offs: press tag + new-die stamp ── */}
      <div style={{ display: "flex", gap: 24, marginTop: 12, borderTop: "1px dashed #999", paddingTop: 10, height: "2.2in", overflow: "hidden", breakInside: "avoid" }}>
        <div className="vt" style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 11, height: "100%", overflow: "hidden" }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 16, fontWeight: 700, borderLeft: "3px solid #000", paddingLeft: 3 }}><span>{job.jobNumber}</span><span style={{ fontWeight: 400, marginLeft: 30 }}>{co.name}</span></div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, borderLeft: "1px solid #000" }}><span><span className="box">{job.pressCheck ? "X" : ""}</span>Press Check</span><span style={{ background: "#999", color: "#000", fontWeight: 700, padding: "3px 1px", display: "inline-flex", alignItems: "center", gap: 4 }}>PAPER<span style={{ display: "inline-block", width: 18, height: 18, borderRadius: "50%", background: "#fff", border: "1px solid #000" }} /></span><span style={{ fontWeight: 700 }}>Due: {F("dueDate", d(job.dueDate))}</span></div>
          <div style={{ display: "flex", gap: 10, fontWeight: 700 }}><span>{F("name", job.name)}</span><span style={{ fontWeight: 400 }}><span className="box">{job.ledInk ? "X" : ""}</span>LED INK</span><span style={{ fontWeight: 400, fontSize: 9 }}>{job.varnish || ""}</span></div>
          <div style={{ display: "flex", gap: 10 }}><b style={{ fontSize: 14, fontStyle: "italic", textDecoration: "underline" }}>Press:</b>{first ? <span>{first.formNumber || ""}&nbsp;&nbsp;{num(first.finishCount)}&nbsp;&nbsp;{first.runningSize || ""}&nbsp;&nbsp;{first.imposition || ""}&nbsp;&nbsp;{upShown(first)}&nbsp;&nbsp;{xx(first.inkSpec)}</span> : null}</div>
          <div style={{ fontWeight: 700, fontSize: 10 }}>{stockRaw[0]?.description || ""}<br />{stockRaw[0]?.detail || ""}</div>
          <div style={{ display: "flex", gap: 10 }}><b style={{ fontStyle: "italic", textDecoration: "underline" }}>Bindery:</b><span>{binderyShort}</span></div>
        </div>
        <div style={{ flex: 1 }} />
        <div className="vt" style={{ border: "1.5px solid #000", height: "100%", display: "flex", flexDirection: "column", gap: 8, padding: 6, color: "#777", fontSize: 13, textAlign: "center", overflow: "hidden" }}>
          <div style={{ alignSelf: "center" }}>STAMP HERE FOR NEW DIE<br />TEAR OFF AND PUT ON<br />DARRIN&apos;S DESK AFTER<br />APPROVAL</div>
          <div style={{ color: "#000", fontWeight: 700, fontSize: 12, alignSelf: "center" }}>{job.jobNumber}&nbsp;&nbsp;&nbsp;&nbsp;{co.name}</div>
        </div>
        <div style={{ width: 30, border: "1px solid #000", background: "#ddd", height: "100%" }} />
        <div style={{ flex: 1 }} />
      </div>

    </>
  );

  return (
    <div className="tk print-color">
      <style>{`
        @page { size: 11in 17in; margin: 0.25in; }
        @media print { html, body { margin: 0 !important; padding: 0 !important; } .tk { zoom: ${fit.toFixed(3)}; width: 8.2in; } }
        @media print { .noprint { display: none !important; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
        body { background: #fff; }
        .tk { width: 7.85in; margin: 0 auto; font-family: Arial, Helvetica, sans-serif; color: #000; font-size: 11px; }
        .tk table { width: 100%; border-collapse: collapse; table-layout: fixed; }
        .l { font-size: 10px; color: #222; white-space: nowrap; }
        .v { font-weight: 700; font-size: 13px; border-bottom: 1px dotted #333; display: inline-block; min-height: 15px; vertical-align: bottom; }
        .hd { background: #d9d9d9; font-size: 11px; text-align: center; border: 1px solid #fff; padding: 1px 2px; line-height: 1.05; }
        .g td { border: 1px solid #fff; background: #ececec; height: 16px; padding: 0 4px; font-weight: 700; font-size: 11.5px; overflow: hidden; white-space: nowrap; }
        .w td { border: 1px solid #ccc; height: 16px; padding: 0 4px; font-weight: 700; font-size: 11.5px; overflow: hidden; white-space: nowrap; }
        .dot { border-bottom: 1px dotted #333; height: 17px; font-weight: 700; font-size: 12px; padding-left: 2px; white-space: nowrap; overflow: hidden; }
        .box { display: inline-block; width: 11px; height: 11px; border: 1px solid #000; text-align: center; line-height: 10px; font-size: 10px; margin-right: 3px; vertical-align: -1px; }
        .rd { display: inline-block; width: 11px; height: 11px; border: 1px solid #000; border-radius: 50%; margin: 0 3px 0 10px; vertical-align: -1px; position: relative; }
        .rd.on::after { content: ""; position: absolute; inset: 2px; background: #000; border-radius: 50%; }
        .vt { writing-mode: vertical-rl; transform: rotate(180deg); }
        .tg { cursor: pointer; outline: 2px solid #c99700; outline-offset: 1px; }
        .ed:focus { outline: 2px solid #15803d; background: #fff; }
        .tk .dot:has(.ed), .tk .g td:has(.ed), .tk .w td:has(.ed) { overflow: visible; height: auto; }
      `}</style>

      <ResultsBar jobId={jobId} editing={edit} />
      <div className="noprint" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid #ddd", marginBottom: 8 }}>
        <a href={viewOnly ? "/dashboard/jobs" : `/dashboard/jobs/${jobId}`} style={{ color: "#15803d", fontSize: 14, textDecoration: "none" }}>&larr; {viewOnly ? "Back to Jobs" : "Back to Job"}</a>
        {viewOnly ? <span style={{ fontSize: 13, color: "#666" }}>View only</span> : <button type="button" onClick={() => { setEdit((v) => !v); setStatus(""); }} aria-pressed={edit} style={{ background: edit ? "#fff7c2" : "#fff", color: "#000", padding: "8px 16px", borderRadius: 8, fontSize: 14, fontWeight: 700, border: "2px solid #c99700", cursor: "pointer" }}>{edit ? "Done editing" : "Edit this ticket"}</button>}
        {edit && <button type="button" onClick={undo} disabled={!steps.length} title={steps.length ? "Put back the last change" : "Nothing to undo yet"} style={{ background: "#fff", color: steps.length ? "#000" : "#999", padding: "8px 16px", borderRadius: 8, fontSize: 14, fontWeight: 700, border: `2px solid ${steps.length ? "#c99700" : "#ddd"}`, cursor: steps.length ? "pointer" : "default" }}>&#8630; Undo{steps.length ? ` (${steps.length})` : ""}</button>}
        <a href={`/print/proof-form/${jobId}`} target="_blank" rel="noreferrer" style={{ background: "#fff", color: "#000", padding: "8px 16px", borderRadius: 8, fontSize: 14, fontWeight: 700, border: "2px solid #15803d", textDecoration: "none" }}>Proof Form</a>
        {/dermazone/i.test(co.name || "") && <a href={`/print/dermazone-qa/${jobId}`} target="_blank" rel="noreferrer" style={{ background: "#fff", color: "#000", padding: "8px 16px", borderRadius: 8, fontSize: 14, fontWeight: 700, border: "2px solid #15803d", textDecoration: "none" }}>Dermazone QA</a>}
        <span style={{ fontSize: 12, color: "#666" }}>Prints on 11 x 17 (ledger) · {copies === 1 ? <a href="?copies=3" style={{ color: "#15803d" }}>switch to 3 copies</a> : <>{copies} copies · <a href="?" style={{ color: "#15803d" }}>just 1</a></>}</span>
        <button onClick={() => { flushSync(() => setEdit(false)); window.print(); }} style={{ background: "#15803d", color: "#fff", padding: "9px 22px", borderRadius: 8, fontSize: 14, fontWeight: 700, border: 0, cursor: "pointer" }}>{copies > 1 ? `Print ${copies} copies` : "Print Job Ticket"}</button>
      </div>

      {edit && <div className="noprint" style={{ background: "#fff7c2", border: "1px solid #c99700", borderRadius: 6, padding: "6px 10px", marginBottom: 8, fontSize: 12.5 }}>
        <b>Editing.</b> Type in any yellow box, or click a round or square box to check it. Each change saves when you click out of the box. {status && <b role="status" style={{ color: /did not save|already exists|can't/i.test(status) ? "#b00000" : "#15803d" }}>{status}</b>}
        <div style={{ marginTop: 2, color: "#444" }}>An address or phone changed here changes this ticket only. To use a different customer, start a new job.</div>
      </div>}
      {Array.from({ length: edit ? 1 : copies }, (_, n) => <div key={n} ref={n === 0 ? sheetRef : undefined} onClick={startEdit} style={n < (edit ? 1 : copies) - 1 ? { breakAfter: "page", pageBreakAfter: "always" } : undefined}>{sheet}</div>)}

      {/* ── Page 2: quote-request extras (not on the FileMaker ticket) ── */}
      {qr && (() => {
        const rows: [string, string][] = [];
        const push = (l: string, v: any) => { if (v == null || v === "" || v === false) return; rows.push([l, v === true ? "Yes" : String(v)]); };
        push("Pickup from", qr.pickupJobNumber); push("Low-res proofs", qr.lowResProofs); push("Hi-res proofs", qr.hiResProofs); push("Orientation", qr.orientation);
        push("Flood UV", qr.floodUv && (qr.uvSides || "yes")); push("Spot UV", qr.spotUv && (qr.uvSides || "yes")); push("Flood LED UV", qr.floodLedUv && (qr.ledUvSides || "yes")); push("Spot LED UV", qr.spotLedUv && (qr.ledUvSides || "yes"));
        push("Aqueous", qr.aqueous); push("Dry trap", qr.drytrap); push("Fold type", qr.foldType); push("Saddle stitch", qr.saddleStitch); push("Corner stitch", qr.cornerStitch);
        push("Perfect bind", qr.perfectBind); push("Plastic coil", qr.plasticCoil); push("Wire-O", qr.wireO); push("GBC", qr.gbc); push("Case bind", qr.caseBind); push("Lamination", qr.lamination);
        push("Foil", qr.foil && `${qr.foil}${qr.foilIsNew ? " (NEW)" : ""}`); push("Emboss", qr.emboss && `${qr.emboss}${qr.embossIsNew ? " (NEW)" : ""}`);
        push("Die cut", qr.dieCut && `${qr.existingDieNumber ? `#${qr.existingDieNumber}` : "yes"}${qr.dieVHSize ? ` (${qr.dieVHSize})` : ""}`);
        push("Drill", qr.drill); push("Punch", qr.punch); push("Score", qr.score); push("Perf", qr.perf); push("Round corner", qr.roundCorner); push("Numbering", qr.numbering);
        push("NCR pad", qr.ncrPad); push("Band", qr.bandIn); push("Wrap", qr.wrapIn); push("Pad", qr.padIn); push("Mailing", qr.mailingServices);
        push("Wafer seal", qr.waferSeal && `${qr.waferSealTabs ? `x${qr.waferSealTabs}` : ""}${qr.waferSealLocation ? ` @ ${qr.waferSealLocation}` : ""}`);
        push("# Pockets", qr.numPockets); push("Artwork", qr.artworkIsNew ? "NEW" : qr.artworkFileName || qr.artworkUrl || null); push("Vendor", qr.vendorName);
        if (!rows.length && !qr.customColorCoatingNotes) return null;
        return (
          <div style={{ breakBefore: "page", pageBreakBefore: "always", paddingTop: 12 }}>
            <div style={{ fontWeight: 700, fontSize: 14, borderBottom: "2px solid #000", marginBottom: 6 }}>{job.jobNumber} {co.name}: from quote request #{qr.requestNumber}</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "3px 14px", fontSize: 12 }}>
              {rows.map(([k, v]) => <div key={k} style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px dotted #999" }}><span style={{ color: "#555" }}>{k}</span><b>{v}</b></div>)}
            </div>
            {qr.customColorCoatingNotes && <div style={{ marginTop: 6, fontSize: 12 }}><b>Color/coating notes:</b> {qr.customColorCoatingNotes}</div>}
          </div>
        );
      })()}
    </div>
  );
}

// Carrie 12/9/26: in FileMaker, after a Previous Jobs search she opens one ticket and then
// scrolls through every full ticket in the results. This bar walks the saved search results
// (the Previous Jobs page keeps them in sessionStorage) one ticket at a time; arrow keys too.
function ResultsBar({ jobId, editing }: { jobId: string; editing: boolean }) {
  const [ids, setIds] = useState<string[] | null>(null);
  const [total, setTotal] = useState(0);
  useEffect(() => {
    try {
      const s = JSON.parse(sessionStorage.getItem("gz-jobs-find") || "null");
      const list: string[] = Array.isArray(s?.hits) ? s.hits.map((h: any) => String(h.id)) : [];
      if (list.includes(jobId)) { setIds(list); setTotal(Number(s.total) || list.length); }
    } catch { /* no saved search */ }
  }, [jobId]);
  const i = ids ? ids.indexOf(jobId) : -1;
  const go = (k: number) => { if (ids && ids[k]) window.location.href = `/dashboard/jobs/${ids[k]}/print`; };
  useEffect(() => {
    if (!ids || editing) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); go(i + 1); }
      if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); go(i - 1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  if (!ids || i < 0) return null;
  const btn = (on: boolean): React.CSSProperties => ({ background: on ? "#15803d" : "#e5e7eb", color: on ? "#fff" : "#9ca3af", padding: "7px 16px", borderRadius: 8, fontSize: 14, fontWeight: 700, border: 0, cursor: on ? "pointer" : "default" });
  return (
    <div className="noprint" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, padding: "8px 10px", margin: "6px 0 0", background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 8 }}>
      <a href="/dashboard/jobs/find" style={{ color: "#15803d", fontSize: 14, textDecoration: "none" }}>&larr; Back to results</a>
      <button type="button" onClick={() => go(i - 1)} disabled={i === 0} style={btn(i > 0)}>&#9664; Previous</button>
      <span style={{ fontSize: 14, fontWeight: 700 }}>Ticket {i + 1} of {ids.length}{total > ids.length ? ` (first ${ids.length} of ${total} found)` : ""}</span>
      <button type="button" onClick={() => go(i + 1)} disabled={i >= ids.length - 1} style={btn(i < ids.length - 1)}>Next &#9654;</button>
      <span style={{ fontSize: 12, color: "#666" }}>{editing ? "Click Done editing to use the arrow keys." : "Or use the arrow keys ← →"}</span>
    </div>
  );
}
