"use client";

// Darrin's letterpress schedule (12/10/26): laid out like his FileMaker screen. One row per job,
// gluers in blue, die cutting in pink, and sort / print buttons across the top. Like FileMaker,
// rows stay put while he types and only re-sort when he clicks a Sort button.
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Loader2, Printer, X } from "lucide-react";

type Block = { machine: string | null; seq: number | null; day: string | null; amount: number | null };
type Row = {
  id: string; jobNumber: string; customer: string; name: string; isTest: boolean; test: boolean; quantity: number; dueDate: string | null; entered: string | null;
  routeStatus: string | null; pressDay: string | null; dieNumber: string; glue: Block; die: Block; impressions: number | null;
};
type Pick = { id: string; jobNumber: string; customer: string; name: string; test: boolean };
type Side = "glue" | "die";
const GLUERS: [string, string][] = [["VEGA-01", "VEGA"], ["OMNI-FOLD", "OMNI"]];
const DIES: [string, string][] = [["YOCO-85E", "85e"], ["YOCO-85T", "85t"], ["HEID-01", "Heidelberg"], ["KLUGE-01", "Kluge"]];
// His button strip, in his order and colors.
const BUTTONS: { side: Side; code: string; label: string; cls: string }[] = [
  { side: "glue", code: "VEGA-01", label: "VEGA", cls: "bg-cyan-100" }, { side: "glue", code: "OMNI-FOLD", label: "OMNI", cls: "bg-cyan-100" },
  { side: "die", code: "YOCO-85E", label: "85e", cls: "bg-pink-200" }, { side: "die", code: "YOCO-85T", label: "85t", cls: "bg-pink-200" },
  { side: "die", code: "HEID-01", label: "Heidelberg", cls: "bg-yellow-200" }, { side: "die", code: "KLUGE-01", label: "Kluge", cls: "bg-blue-200" },
];
const short = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "numeric", day: "numeric", year: "2-digit", timeZone: "UTC" }) : "");
const runDay = (d: string | null) => {
  if (!d) return "";
  const x = new Date(`${d}T12:00:00Z`);
  return `${x.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })} ${x.getUTCMonth() + 1}/${x.getUTCDate()}`;
};
const box = "h-7 rounded border border-gray-500 bg-white px-1 text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:border-gray-300 disabled:bg-gray-100";
const pickText = (j: Pick) => `${j.jobNumber} ${j.customer} - ${j.name}`;

/** Shows "Fri 12/11" like his screen; click it to pick a date. */
function DayBox({ value, label, disabled, onSave, show = runDay, required = false, cls = "" }: { value: string | null; label: string; disabled: boolean; onSave: (d: string | null) => void; show?: (d: string | null) => string; required?: boolean; cls?: string }) {
  const [edit, setEdit] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const typing = useRef(false), cancel = useRef(false);
  useEffect(() => {
    if (!edit) return;
    typing.current = false; cancel.current = false;
    ref.current?.focus();
    try { ref.current?.showPicker(); } catch { /* typing the date still works */ }
  }, [edit]);
  if (!edit) return <button type="button" aria-label={`${label}: ${show(value) || "no day"}`} disabled={disabled} onClick={() => setEdit(true)} className={`${box} w-[76px] whitespace-nowrap text-center ${cls}`}>{show(value)}</button>;
  const done = () => {
    const el = ref.current;
    setEdit(false);
    if (!el || cancel.current || el.validity.badInput) return; // half-typed: leave what was there
    const v = el.value;
    if ((v && !/^20\d\d-/.test(v)) || (required && !v)) return;
    if ((v || null) !== value) onSave(v || null);
  };
  // A pick from the calendar saves at once; a typed date saves on Enter or when he leaves the box.
  return <div className="relative h-7 w-[76px]"><input ref={ref} type="date" aria-label={label} defaultValue={value || ""} onBlur={done} onChange={() => { if (!typing.current) ref.current?.blur(); }}
    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); ref.current?.blur(); } else if (e.key === "Escape") { cancel.current = true; ref.current?.blur(); } else typing.current = true; }} className={`${box} absolute -left-4 top-0 z-[5] w-[112px]`} /></div>;
}

/** A number box: saves on Enter or when he leaves it. `auto` is our own figure, shown until he types one. */
function NumBox({ value, auto, label, width, disabled, onSave }: { value: number | null; auto?: number | null; label: string; width: string; disabled: boolean; onSave: (n: number | null) => void }) {
  const show = value === null ? "" : value.toLocaleString("en-US");
  const [t, setT] = useState(show);
  useEffect(() => setT(show), [show]);
  return <input aria-label={label} inputMode="numeric" disabled={disabled} value={t} placeholder={auto ? auto.toLocaleString("en-US") : ""} onChange={(e) => setT(e.target.value.replace(/[^\d,]/g, ""))}
    onBlur={() => { const n = Number(t.replace(/\D/g, "")) || null; if (n === value) setT(show); else onSave(n); }}
    onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} className={`${box} ${width} text-center font-semibold placeholder:font-normal placeholder:text-gray-500`} />;
}


export function LetterpressGrid({ search, showTest, statuses, onChanged }: { search: string; showTest: boolean; statuses: string[]; onChanged: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [addable, setAddable] = useState<Pick[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [err, setErr] = useState("");
  const [order, setOrder] = useState<string[]>([]);
  const [sort, setSort] = useState<Side>("die");
  const [only, setOnly] = useState<string | null>(null);
  const [add, setAdd] = useState("");
  // Saves go one at a time, so a machine pick is always in before the day that follows it.
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  // Machine, then day, then his # within the day: the order the rows run.
  const sorted = (list: Row[], side: Side) => {
    const rank = (c: string | null) => { const i = (side === "glue" ? GLUERS : DIES).findIndex(([k]) => k === c); return i < 0 ? 9 : i; };
    const key = (r: Row) => [rank(r[side].machine), r[side].day || "9999", String(r[side].seq ?? 999).padStart(3, "0"), r.dueDate || "9999", r.jobNumber].join("|");
    return [...list].sort((a, b) => (key(a) < key(b) ? -1 : 1)).map((r) => r.id);
  };
  const load = async (side?: Side, top?: string) => {
    try {
      const r = await fetch("/api/jobs/letterpress");
      const d = await r.json();
      if (!r.ok) { setErr(d.error || "Could not load"); setRows((x) => x || []); return; }
      setRows(d.rows); setAddable(d.addable); setCanEdit(!!d.canEdit);
      if (side) { const ids = sorted(d.rows, side); setOrder(top ? [top, ...ids.filter((x) => x !== top)] : ids); }
    } catch { setErr("Could not load"); setRows((x) => x || []); }
  };
  useEffect(() => { load("die"); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const send = (body: any, url = "/api/jobs/letterpress", method = "POST"): Promise<boolean> => {
    const go = async () => {
      let problem = "Could not save. Check the connection and try again.";
      try {
        const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        if (r.ok) { setErr(""); return true; }
        problem = (await r.json().catch(() => ({}))).error || "Could not save";
      } catch { /* problem already set */ }
      setErr(problem);
      await load(); // put back what is really saved
      return false;
    };
    const p = queue.current.then(go, go);
    queue.current = p;
    return p;
  };
  const patch = (id: string, ch: (r: Row) => Row) => setRows((rs) => (rs || []).map((r) => (r.id === id ? ch(r) : r)));
  const set = (r: Row, side: Side, ch: Partial<Block>) => {
    patch(r.id, (x) => ({ ...x, [side]: ch.machine === null ? { machine: null, seq: null, day: null, amount: null } : { ...x[side], ...ch } }));
    send({ jobId: r.id, action: "set", side, ...ch });
  };
  // The job's own due date: the ticket and every other list show the same one (Darrin 12/16/26).
  const setDue = async (r: Row, dueDate: string) => {
    patch(r.id, (x) => ({ ...x, dueDate }));
    if (await send({ jobId: r.id, action: "due", dueDate })) onChanged();
  };
  const setStatus = async (r: Row, routeStatus: string) => {
    patch(r.id, (x) => ({ ...x, routeStatus }));
    if (await send({ routeStatus }, `/api/jobs/${r.id}/routing`, "PATCH")) { onChanged(); if (routeStatus === "COMP" || routeStatus === "DEL") load(); }
  };
  const resort = (side: Side, code: string | null) => { setSort(side); setOnly(code); setOrder(sorted(rows || [], side)); };
  const choices = addable.filter((j) => showTest || !j.test);
  const addJob = async (text: string) => {
    const t = text.trim();
    const j = choices.find((x) => pickText(x) === t) || choices.find((x) => x.jobNumber.toLowerCase() === t.toLowerCase());
    if (!j) { setErr(`"${t}" isn't an open job you can add. Pick one from the list.`); return; }
    setAdd("");
    if (await send({ jobId: j.id, action: "add" })) { setOnly(null); await load(sort, j.id); }
  };
  const remove = async (r: Row) => {
    if (!window.confirm(`Take ${r.jobNumber} off the letterpress schedule? Its machines, days and counts are cleared. The job itself stays.`)) return;
    if (await send({ jobId: r.id, action: "remove" })) load();
  };

  const q = search.trim().toLowerCase();
  const list = useMemo(() => {
    const at = new Map(order.map((id, i) => [id, i]));
    return (rows || []).filter((r) => (showTest || !r.test) && (!only || r.glue.machine === only || r.die.machine === only) && (!q || [r.jobNumber, r.customer, r.name, r.dieNumber].some((v) => v.toLowerCase().includes(q))))
      .sort((a, b) => (at.get(a.id) ?? 1e6) - (at.get(b.id) ?? 1e6));
  }, [rows, order, only, q, showTest]);

  if (!rows) return <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>;
  const th = "sticky top-0 z-10 whitespace-nowrap border-b border-gray-400 px-1 py-1.5 text-xs font-semibold text-gray-900";
  const td = "whitespace-nowrap border-b border-gray-200 px-1 py-1";
  const gray = `${td} group-hover:bg-gray-50`, blue = `${td} bg-cyan-50`, pink = `${td} bg-fuchsia-50`;
  const machine = (r: Row, side: Side) => (
    <select aria-label={`${side === "glue" ? "Gluer" : "Die cutter"} for ${r.jobNumber}`} disabled={!canEdit} value={r[side].machine || ""} onChange={(e) => set(r, side, { machine: e.target.value || null })} className={`${box} ${side === "glue" ? "w-[68px]" : "w-[90px]"}`}>
      <option value="">-</option>
      {(side === "glue" ? GLUERS : DIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
    </select>
  );
  const btn = "border border-gray-700 px-3 text-sm font-semibold text-gray-900 hover:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500";
  const sortBtn = (side: Side, l1: string, l2: string, cls: string) => (
    <button type="button" aria-pressed={sort === side && !only} onClick={() => resort(side, null)} className={`${btn} ${cls} leading-tight ${sort === side && !only ? "ring-2 ring-gray-900" : ""}`}>{l1}<br />{l2}</button>
  );
  const machineBtn = (b: (typeof BUTTONS)[number]) => (
    <div key={b.code} className={`flex flex-col ${only === b.code ? "ring-2 ring-gray-900" : ""}`}>
      <button type="button" aria-pressed={only === b.code} onClick={() => resort(b.side, only === b.code ? null : b.code)} className={`${btn} ${b.cls} border-b-0 py-0.5`}>{b.label} Sched</button>
      <a href={`/print/schedules?m=${b.code}`} target="_blank" rel="noreferrer" className={`${btn} ${b.cls} inline-flex items-center justify-center gap-1 py-0.5`}><Printer className="h-3.5 w-3.5" />{b.label} Print</a>
    </div>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-stretch gap-2">
        {sortBtn("glue", "SORT BOTH", "GLUERS", "bg-cyan-300")}
        {BUTTONS.filter((b) => b.side === "glue").map(machineBtn)}
        {sortBtn("die", "SORT ALL", "DIE CUTTERS", "bg-fuchsia-300")}
        {BUTTONS.filter((b) => b.side === "die").map(machineBtn)}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {canEdit && (
          <form onSubmit={(e) => { e.preventDefault(); if (add.trim()) addJob(add); }} className="flex items-center gap-2">
            <label htmlFor="lp-add" className="text-gray-600">Add a job</label>
            <input id="lp-add" list="lp-jobs" autoComplete="off" value={add} onChange={(e) => { const v = e.target.value; setAdd(v); if (choices.some((j) => pickText(j) === v)) addJob(v); }} placeholder="Job # or customer" className="h-9 w-72 rounded-md border border-gray-300 px-3" />
            <datalist id="lp-jobs">{choices.map((j) => <option key={j.id} value={pickText(j)} />)}</datalist>
            <button type="submit" className="h-9 rounded-md border border-gray-300 px-3 text-gray-700 hover:bg-gray-50">Add</button>
          </form>
        )}
        <span className="text-gray-600">{only ? `${BUTTONS.find((b) => b.code === only)?.label} only: ` : ""}{list.length} job{list.length === 1 ? "" : "s"}</span>
        {only && <button type="button" onClick={() => resort(sort, null)} className="text-brand-700 underline">Show all</button>}
      </div>
      {err && <div role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{err}</div>}
      <div className="max-h-[75vh] overflow-auto rounded-lg border border-gray-300 bg-white">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead><tr>
            <th className={`${th} left-0 !z-20 bg-gray-100 text-left`}>Job #</th>
            {["Client", "Job"].map((h) => <th key={h} className={`${th} bg-gray-100 text-left`}>{h}</th>)}
            <th className={`${th} bg-gray-100 text-right`}>Qty</th><th className={`${th} bg-gray-100 text-left !text-red-700`}>Due date</th>
            {["Entered", "Status"].map((h) => <th key={h} className={`${th} bg-gray-100 text-left`}>{h}</th>)}
            <th className={`${th} border-l-4 border-l-cyan-400 bg-cyan-200 text-left`}>Folding &amp; glue</th>
            {["#", "Day", "Qty all total"].map((h) => <th key={h} className={`${th} bg-cyan-200`}>{h}</th>)}
            <th className={`${th} bg-cyan-200`} title="The day it runs on press, from the press schedule">Press date</th>
            <th className={`${th} border-l-4 border-l-fuchsia-400 bg-fuchsia-200 text-left`}>Die cutting</th>
            {["#", "Day"].map((h) => <th key={h} className={`${th} bg-fuchsia-200`}>{h}</th>)}
            <th className={`${th} bg-fuchsia-200`} title="Quantity divided by # up, until you type over it">Impressions</th>
            {canEdit && <th className={`${th} bg-gray-100`}><span className="sr-only">Take off</span></th>}
          </tr></thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id} className="group">
                <td className={`${td} sticky left-0 bg-white font-mono font-medium group-hover:bg-gray-50`}><Link href={`/dashboard/jobs/${r.id}`} className="text-brand-700 hover:underline">{r.jobNumber}</Link>{r.isTest && <span className="ml-1 rounded bg-yellow-100 px-1 font-sans text-yellow-900">TEST</span>}</td>
                <td className={`${gray} max-w-[130px] truncate`} title={r.customer}>{r.customer}</td>
                <td className={`${gray} max-w-[170px] truncate`} title={r.name}>{r.name}</td>
                <td className={`${gray} text-right font-semibold tabular-nums`}>{r.quantity.toLocaleString("en-US")}</td>
                <td className={`${gray} font-semibold text-red-700`}>{canEdit ? <DayBox label={`Due date for ${r.jobNumber}`} disabled={false} required show={short} cls="font-semibold !text-red-700" value={r.dueDate} onSave={(d) => { if (d) setDue(r, d); }} /> : short(r.dueDate)}</td>
                <td className={`${gray} text-gray-600`}>{short(r.entered)}</td>
                <td className={gray}>
                  <select aria-label={`Status for ${r.jobNumber}`} value={r.routeStatus || ""} onChange={(e) => setStatus(r, e.target.value)} className={`${box} w-[72px]`}>
                    {!r.routeStatus && <option value="">New</option>}
                    {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </td>
                <td className={`${blue} border-l-4 border-l-cyan-400`}>{machine(r, "glue")}</td>
                <td className={blue}><NumBox width="w-8" label={`Gluer order for ${r.jobNumber}`} disabled={!canEdit || !r.glue.machine} value={r.glue.seq} onSave={(seq) => set(r, "glue", { seq })} /></td>
                <td className={blue}><DayBox label={`Glue day for ${r.jobNumber}`} disabled={!canEdit || !r.glue.machine} value={r.glue.day} onSave={(day) => set(r, "glue", { day })} /></td>
                <td className={blue}><NumBox width="w-[72px]" label={`Pieces to glue for ${r.jobNumber}`} disabled={!canEdit || !r.glue.machine} value={r.glue.amount} auto={r.glue.machine ? r.quantity : null} onSave={(amount) => set(r, "glue", { amount })} /></td>
                <td className={`${blue} text-center text-red-700`}>{runDay(r.pressDay)}</td>
                <td className={`${pink} border-l-4 border-l-fuchsia-400`}>{machine(r, "die")}</td>
                <td className={pink}><NumBox width="w-8" label={`Die cut order for ${r.jobNumber}`} disabled={!canEdit || !r.die.machine} value={r.die.seq} onSave={(seq) => set(r, "die", { seq })} /></td>
                <td className={pink}><DayBox label={`Die cut day for ${r.jobNumber}`} disabled={!canEdit || !r.die.machine} value={r.die.day} onSave={(day) => set(r, "die", { day })} /></td>
                <td className={pink}><NumBox width="w-[72px]" label={`Impressions for ${r.jobNumber}`} disabled={!canEdit || !r.die.machine} value={r.die.amount} auto={r.die.machine ? r.impressions : null} onSave={(amount) => set(r, "die", { amount })} /></td>
                {canEdit && <td className={gray}><button type="button" aria-label={`Take ${r.jobNumber} off letterpress`} title="Take off letterpress" onClick={() => remove(r)} className="rounded p-1 text-gray-500 hover:bg-gray-100 hover:text-red-700"><X className="h-3.5 w-3.5" /></button></td>}
              </tr>
            ))}
            {list.length === 0 && <tr><td colSpan={canEdit ? 17 : 16} className="py-10 text-center text-sm text-gray-600">{rows.length > 0 && (only || q) ? "No jobs match." : "No letterpress jobs yet. Add one above by job # or customer."}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
