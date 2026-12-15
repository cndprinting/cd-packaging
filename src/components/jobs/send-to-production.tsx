"use client";

// CSR's FileMaker move, in one click (Benjy 12/1/26): once the customer signs off
// the final proof, send the job from PRE to Komori or Digital. Darrin and Mike
// get a notice; Darrin still picks the actual press.
// 12/4/26 (demo): pre-press is the CSR's. No Pre-Press board: the CSR works the proof
// with Mike and the customer directly, ticks "Proof approved" here, then sends it.
import { useEffect, useState } from "react";
import { Factory, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

const LABEL: Record<string, string> = { KOM: "Komori", DIG: "Digital", Ricoh: "Ricoh" };

export function SendToProduction({ jobId }: { jobId: string }) {
  const [status, setStatus] = useState<string | null | undefined>(undefined);
  const [canStatus, setCanStatus] = useState(false);
  const [proofOk, setProofOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [tick, setTick] = useState<{ at: string | null; by: string | null; can: boolean }>({ at: null, by: null, can: false });

  useEffect(() => {
    fetch(`/api/jobs/${jobId}/routing`).then((r) => r.json()).then((d) => { if (!d.error) { setStatus(d.routing?.routeStatus || null); setCanStatus(!!d.canStatus); } }).catch(() => {});
    fetch(`/api/jobs/${jobId}/payment`).then((r) => r.json()).then((d) => { if (!d.error) setProofOk(!!d.proofApproved); }).catch(() => {});
    fetch(`/api/jobs/${jobId}/proof`).then((r) => r.json()).then((d) => { if (!d.error) setTick({ at: d.proofApprovedAt, by: d.proofApprovedBy, can: !!d.canTick }); }).catch(() => {});
  }, [jobId]);

  if (status === undefined) return null;
  const inPrepress = !status || status === "PRE";
  // Digital jobs start in DIG (Carrie 12/15/26): nothing to send, but the CSR still ticks the proof.
  const digital = status === "DIG" && !sent;
  if (digital && !tick.can) return null;
  if (!inPrepress && !sent && !digital) return null; // already with production: nothing to do here
  if (!canStatus && !tick.can && !sent) return null;

  const setProof = async (approved: boolean) => {
    setBusy(true); setErr(null);
    const r = await fetch(`/api/jobs/${jobId}/proof`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approved }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error || "Could not save"); return; }
    setTick((t) => ({ ...t, at: d.proofApprovedAt, by: d.proofApprovedBy }));
    // The tick is the proof half of the press gate; re-read it (old-style proofs may also count).
    const p = await fetch(`/api/jobs/${jobId}/payment`).then((x) => x.json()).catch(() => ({}));
    setProofOk(!!p.proofApproved);
  };

  const send = async (dest: string) => {
    if (!confirm(`Send this job to ${LABEL[dest]}? Darrin and Mike get a notice.`)) return;
    setBusy(true); setErr(null);
    const r = await fetch(`/api/jobs/${jobId}/routing`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ routeStatus: dest, from: "job" }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error || "Could not send it"); return; }
    setSent(dest); setStatus(dest);
  };

  return (
    <Card className="border-sky-200 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2">
          <Factory className="mt-0.5 h-5 w-5 text-sky-600" />
          <div>
            <div className="font-semibold text-sky-900">{sent ? `Sent to ${LABEL[sent]}. Darrin and Mike were notified.` : digital ? "Digital job" : "Ready for production?"}</div>
            {!sent && <div className="text-xs text-gray-500">{digital ? (proofOk ? "Proof approved. Already in Digital, nothing to send." : "Already in Digital. Tick Proof approved once the customer signs off.") : proofOk ? "Proof approved. Send it to Komori or Digital; Darrin picks the press." : "Work the proof with Mike and the customer, then tick Proof approved."}</div>}
          </div>
        </div>
        {!sent && (
          <label className={`flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm ${tick.at ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-gray-300 bg-white text-gray-800"} ${tick.can ? "cursor-pointer" : "opacity-70"}`}>
            <input type="checkbox" className="h-4 w-4" checked={!!tick.at} disabled={!tick.can || busy} onChange={(e) => setProof(e.target.checked)} aria-label="Proof approved by the customer" />
            <span><b>Proof approved</b>{tick.at && <span className="block text-[11px] font-normal text-emerald-800">{tick.by || ""}, {new Date(tick.at).toLocaleDateString("en-US")}</span>}</span>
          </label>
        )}
        {!sent && !digital && (
          <div className="flex gap-2">
            {["KOM", "DIG"].map((k) => (
              <Button key={k} size="sm" disabled={busy || !proofOk || !canStatus} onClick={() => send(k)}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : `Send to ${LABEL[k]}`}</Button>
            ))}
          </div>
        )}
      </div>
      {err && <div className="mt-2 text-xs text-red-600">{err}</div>}
    </Card>
  );
}
