"use client";

// Printed machine schedules (Darrin 11/18/26): one sheet per machine, in his
// order. ?m=CODE prints one; no m prints all seven.
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

type J = { id: string; jobNumber: string; name: string; quantity: number; dueDate: string | null; customer: string; inks: string | null; foils: string | null; dieNumber: string | null; routeStatus: string | null; notes: string | null; priority: string; status?: string; runDate?: string | null; impressions?: number | null; numberUp?: number | null; upText?: string | null; sheetSize?: string | null; layout?: string | null; paper?: string | null; dieCutter?: string | null; gluer?: string | null; glueDate?: string | null; press?: string | null };
type M = { code: string; name: string; kind: string; plateDate?: string; jobs: J[] };
const GLUER: Record<string, string> = { "VEGA-01": "Vega", "OMNI-FOLD": "Omni" };
const DIE: Record<string, string> = { "YOCO-85E": "Yoco 85e", "YOCO-85T": "Yoco 85t", "KLUGE-01": "Kluge", "HEID-01": "Heidelberg" };
const runDay = (d: string | null | undefined) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "numeric", day: "numeric", year: "2-digit" }) : "");
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-US", { timeZone: "UTC", month: "2-digit", day: "2-digit", year: "2-digit" }) : "");

function Sheets() {
  const sp = useSearchParams();
  const [ms, setMs] = useState<M[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    const m = sp.get("m"), pd = sp.get("plateDate");
    const q = [m && `m=${encodeURIComponent(m)}`, pd && `plateDate=${encodeURIComponent(pd)}`].filter(Boolean).join("&");
    fetch(`/api/schedule/machines${q ? `?${q}` : ""}`).then(async (r) => { const d = await r.json(); if (!r.ok) setErr(d.error || "Could not load"); else setMs(d.machines || []); }).catch(() => setErr("Could not load"));
  }, [sp]);
  if (err) return <div style={{ padding: 40, fontFamily: "Arial" }}>{err}. Sign in to Godzilla and try again.</div>;
  if (!ms) return <div style={{ padding: 40, fontFamily: "Arial" }}>Loading...</div>;
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const th: React.CSSProperties = { borderBottom: "2px solid #111", textAlign: "left", padding: "4px 6px", fontSize: 12 };
  const td: React.CSSProperties = { borderBottom: "1px solid #bbb", padding: "6px", fontSize: 12, verticalAlign: "top" };
  return (
    <div className="wrap">
      <style>{`
        @page { size: letter landscape; margin: 0.4in; }
        body { background: #fff; }
        .wrap { font-family: Arial, Helvetica, sans-serif; color: #111; max-width: 10in; margin: 0 auto; padding: 20px 0; }
        .sheet { page-break-after: always; margin-bottom: 40px; }
        .sheet:last-child { page-break-after: auto; }
        .noprint { margin-bottom: 16px; }
        .noprint button { background: #15803d; color: #fff; border: 0; padding: 8px 16px; border-radius: 6px; font-size: 14px; cursor: pointer; }
        @media print { .noprint { display: none; } .wrap { padding: 0; } .sheet { margin-bottom: 0; } }
      `}</style>
      <div className="noprint"><button onClick={() => window.print()}>Print</button></div>
      {ms.map((m) => (
        <div key={m.code} className="sheet">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", borderBottom: "3px solid #111", paddingBottom: 4, marginBottom: 8 }}>
            <div style={{ fontSize: 24, fontWeight: 700 }}>{m.name}{m.kind === "plating" && m.plateDate ? <span style={{ fontSize: 15, fontWeight: 400 }}> · printing {new Date(`${m.plateDate}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}</span> : null}</div>
            <div style={{ fontSize: 13 }}>{today} · C&amp;D Printing &amp; Packaging</div>
          </div>
          {m.jobs.length === 0 ? <div style={{ padding: "20px 0", fontSize: 14 }}>Nothing scheduled.</div> : m.kind === "plating" ? (
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr>
                <th style={{ ...th, width: 24 }}>#</th><th style={th}>Job #</th><th style={th}>Customer</th><th style={th}>Job</th><th style={{ ...th, textAlign: "right" }}>Qty</th><th style={th}>Due</th><th style={th}>Ink</th><th style={th}>Press</th><th style={th}>Notes</th><th style={{ ...th, width: 50 }}>Done</th>
              </tr></thead>
              <tbody>{m.jobs.map((j, i) => (
                <tr key={j.id}>
                  <td style={td}>{i + 1}</td>
                  <td style={{ ...td, fontWeight: 700 }}>{j.jobNumber}</td>
                  <td style={td}>{j.customer}</td>
                  <td style={td}>{j.name}</td>
                  <td style={{ ...td, textAlign: "right" }}>{(j.quantity || 0).toLocaleString()}</td>
                  <td style={td}>{day(j.dueDate)}</td>
                  <td style={td}>{j.inks || ""}</td>
                  <td style={td}>{j.press || ""}</td>
                  <td style={{ ...td, maxWidth: 220 }}>{(j.notes || "").slice(0, 160)}</td>
                  <td style={td}>&#9744;</td>
                </tr>
              ))}</tbody>
            </table>
          ) : (
            // Operator cards, like Darrin's FileMaker machine schedule (Benjy 12/1/26).
            <div>{(() => { let lastDay: string | null | undefined = undefined, n = 0; return m.jobs.map((j) => {
              if (j.runDate !== lastDay) { lastDay = j.runDate; n = 0; }
              n++;
              const lab: React.CSSProperties = { fontSize: 10, color: "#555", textTransform: "uppercase" };
              const box: React.CSSProperties = { border: "1px solid #111", padding: "2px 6px", fontSize: 13, fontWeight: 700, minHeight: 18 };
              return (
                <div key={j.id} style={{ display: "grid", gridTemplateColumns: "92px 1fr 1fr 190px", gap: 8, border: "2px solid #111", padding: 8, marginBottom: 8, pageBreakInside: "avoid" }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{runDay(j.runDate) || "No day"}</div>
                    <div style={lab}>Priority</div><div style={{ ...box, fontSize: 18, textAlign: "center" }}>{(j as any).seq ?? n}</div>
                    <div style={{ ...lab, marginTop: 4 }}>Qty</div><div style={box}>{((j as any).runQty ?? j.quantity ?? 0).toLocaleString()}</div>
                    <div style={{ ...lab, marginTop: 4 }}>Die #</div><div style={box}>{j.dieNumber || ""}</div>
                  </div>
                  <div>
                    <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}><span style={{ fontWeight: 900, fontSize: 16 }}>{j.jobNumber}</span><span style={{ fontWeight: 700, fontSize: 14 }}>{j.customer}</span></div>
                    <div style={{ fontSize: 14, marginTop: 2 }}>{j.name}</div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(4, auto)", gap: "2px 10px", marginTop: 6, fontSize: 12 }}>
                      <span style={lab}># up</span><span style={lab}>Sheet</span><span style={lab}>Layout</span><span style={lab}>Total imp.</span>
                      <b>{j.upText || j.numberUp || ""}</b><b>{j.sheetSize || ""}</b><b>{j.layout || ""}</b><b style={{ fontSize: 15 }}>{j.impressions ? j.impressions.toLocaleString() : ""}</b>
                    </div>
                    <div style={{ marginTop: 6 }}><span style={lab}>Paper: </span><b style={{ fontSize: 13 }}>{j.paper || ""}</b></div>
                  </div>
                  <div style={{ fontSize: 12 }}>
                    <div><span style={lab}>Status </span><b>{j.routeStatus || ""}</b> &nbsp; <span style={lab}>Due </span><b>{day(j.dueDate)}</b></div>
                    <div style={{ marginTop: 4 }}><span style={lab}>Die cut </span><b>{j.dieCutter ? DIE[j.dieCutter] || j.dieCutter : ""}</b></div>
                    <div style={{ marginTop: 2 }}><span style={lab}>Fold &amp; glue </span><b>{j.gluer ? GLUER[j.gluer] || j.gluer : ""}</b></div>
                    <div style={{ marginTop: 2 }}><span style={lab}>Glue date </span><b>{runDay(j.glueDate)}</b></div>
                    {(j.inks || j.foils) && <div style={{ marginTop: 2 }}><span style={lab}>Ink </span>{j.inks || ""}{j.foils ? <> &nbsp; <span style={lab}>Foil </span>{j.foils}</> : null}</div>}
                  </div>
                  <div style={{ fontSize: 12, whiteSpace: "pre-wrap", borderLeft: "1px solid #bbb", paddingLeft: 6 }}>{(j.notes || "").slice(0, 600)}<div style={{ marginTop: 6 }}>Done &#9744;</div></div>
                </div>
              );
            }); })()}</div>
          )}
        </div>
      ))}
    </div>
  );
}

export default function PrintSchedules() {
  return <Suspense fallback={null}><Sheets /></Suspense>;
}
