"use client";

// The estimate a job ticket came from, shown where accounting bills it (Denise 12/4/26):
// estimate # (separate from the job #), its quantity, price and lines, any change orders,
// the estimate PDF if it was attached, and how the bill compares with the estimate.
const usd = (n: number | null | undefined) => (n === null || n === undefined ? "" : `$${Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const day = (v: any) => (v ? new Date(v).toLocaleDateString("en-US") : "");

export function EstimatePanel({ b, billed }: { b: any; billed?: number }) {
  if (!b) return null;
  const e = b.estimate;
  const j = b.job;
  const base = e ? Number(e.original?.totalPrice ?? e.totalPrice) || 0 : 0;
  const diff = e && base && billed !== undefined ? Math.round((billed - base) * 100) / 100 : b.variance;
  return (
    <div className="rounded-md border border-sky-200 bg-sky-50/60 p-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="font-medium text-gray-900">
          Job <a href={`/dashboard/jobs/${j.id}`} target="_blank" rel="noreferrer" className="text-brand-700 hover:underline">{j.jobNumber}</a>
          <span className="mx-1.5 text-gray-300">|</span>
          {e ? <>Estimate {e.source === "godzilla" ? <a href={`/dashboard/quotes/${e.id}`} target="_blank" rel="noreferrer" className="text-brand-700 hover:underline">{e.number}</a> : <b>{e.number}</b>}<span className="ml-1 text-xs font-normal text-gray-500">({e.source === "em" ? "E&M" : "Godzilla"}{e.revision > 1 ? `, revision ${e.revision}` : ""})</span></>
            : <span className="text-gray-500">{j.estimateNumber ? `Estimate ${j.estimateNumber} (not linked)` : "No estimate on this job"}</span>}
        </div>
        {e && <div className="text-xs text-gray-500">{day(e.date)}</div>}
      </div>
      {e && (
        <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 md:grid-cols-4">
          <div><div className="text-[11px] text-gray-500">Estimate qty</div><div>{e.quantity ? Number(e.quantity).toLocaleString() : ""}</div></div>
          <div><div className="text-[11px] text-gray-500">Estimate price</div><div className="font-medium">{usd(e.original?.totalPrice ?? e.totalPrice)}</div></div>
          <div><div className="text-[11px] text-gray-500">Job qty</div><div>{j.quantity ? Number(j.quantity).toLocaleString() : ""}</div></div>
          <div><div className="text-[11px] text-gray-500">Agreed price{j.aaCharges ? " + AAs" : ""}</div><div className="font-medium">{usd(j.agreedPrice)}{j.aaCharges ? ` + ${usd(j.aaCharges)}` : ""}</div></div>
        </div>
      )}
      {e?.tiers?.length > 1 && <div className="mt-2 text-xs text-gray-600">Quantities on the estimate: {e.tiers.map((t: any) => `${Number(t.quantity).toLocaleString()}${t.price ? ` at ${usd(t.price)}` : ""}`).join(" · ")}</div>}
      {e?.skus?.length > 0 && <div className="mt-1 text-xs text-gray-600">Items: {e.skus.map((s: any) => `${s.sku || "item"} x ${s.quantity}`).join(" · ")}</div>}
      {e?.changes?.length > 0 && (
        <div className="mt-2 text-xs text-gray-700"><b>Change orders:</b> {e.changes.map((c: any) => `${c.number} ${usd(c.totalPrice)}${c.quantity ? ` (${Number(c.quantity).toLocaleString()})` : ""}${c.note ? `, ${c.note}` : ""}`).join(" · ")}</div>
      )}
      {j.versions?.length > 1 && <div className="mt-1 text-xs text-gray-600">Versions: {j.versions.map((v: any) => `${v.description || "version"} ${Number(v.quantity).toLocaleString()}`).join(" · ")}</div>}
      {e?.specs && <div className="mt-1 line-clamp-3 whitespace-pre-line text-xs text-gray-600">{e.specs}</div>}
      {j.invoiceInstructions && <div className="mt-1 text-xs text-amber-800"><b>Invoice instructions:</b> {j.invoiceInstructions}</div>}
      {e?.files?.length > 0 && <div className="mt-1 text-xs">Estimate file: {e.files.map((f: any) => <a key={f.id} href={f.url} target="_blank" rel="noreferrer" className="mr-2 text-brand-700 hover:underline">{f.name}</a>)}</div>}
      {e && diff !== null && diff !== undefined && Math.abs(diff) >= 0.01 && (
        <div className={`mt-2 rounded px-2 py-1 text-xs ${diff > 0 ? "bg-amber-100 text-amber-900" : "bg-gray-100 text-gray-700"}`}>
          Billing {usd(Math.abs(diff))} {diff > 0 ? "more" : "less"} than the original estimate{e.changes?.length || j.aaCharges ? " (change orders / AAs above)" : ""}.
        </div>
      )}
    </div>
  );
}
