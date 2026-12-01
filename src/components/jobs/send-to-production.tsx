"use client";

// CSR's FileMaker move, in one click (Benjy 12/1/26): once the customer signs off
// the final proof, send the job from PRE to Komori or Digital. Darrin and Mike
// get a notice; Darrin still picks the actual press.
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

  useEffect(() => {
    fetch(`/api/jobs/${jobId}/routing`).then((r) => r.json()).then((d) => { if (!d.error) { setStatus(d.routing?.routeStatus || null); setCanStatus(!!d.canStatus); } }).catch(() => {});
    fetch(`/api/jobs/${jobId}/payment`).then((r) => r.json()).then((d) => { if (!d.error) setProofOk(!!d.proofApproved); }).catch(() => {});
  }, [jobId]);

  if (status === undefined) return null;
  const inPrepress = !status || status === "PRE";
  if (!inPrepress && !sent) return null; // already with production: nothing to do here
  if (!canStatus && !sent) return null;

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
            <div className="font-semibold text-sky-900">{sent ? `Sent to ${LABEL[sent]}. Darrin and Mike were notified.` : "Ready for production?"}</div>
            {!sent && <div className="text-xs text-gray-500">{proofOk ? "Final proof approved. Send it to Komori or Digital; Darrin picks the press." : "Available once the customer approves the final proof."}</div>}
          </div>
        </div>
        {!sent && (
          <div className="flex gap-2">
            {["KOM", "DIG"].map((k) => (
              <Button key={k} size="sm" disabled={busy || !proofOk} onClick={() => send(k)}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : `Send to ${LABEL[k]}`}</Button>
            ))}
          </div>
        )}
      </div>
      {err && <div className="mt-2 text-xs text-red-600">{err}</div>}
    </Card>
  );
}
