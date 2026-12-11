"use client";

// Printable copy of a returned credit application, with the signed Terms and Guaranty
// (owners and accounting only). ?reveal=1 prints the full numbers (and is logged).
import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { CreditAppView } from "@/components/credit/credit-app-view";

/* eslint-disable @typescript-eslint/no-explicit-any, @next/next/no-img-element */
export default function CreditAppPrint() {
  const { id } = useParams<{ id: string }>();
  const reveal = useSearchParams().get("reveal") === "1";
  const [app, setApp] = useState<any>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    fetch(`/api/credit-apps?id=${id}${reveal ? "&reveal=1" : ""}`).then(async (r) => { const d = await r.json(); if (!r.ok) setErr(d.error || "Could not load"); else { setApp(d.app); document.title = `Credit application - ${d.app.customerName}`; } }).catch(() => setErr("Could not load"));
  }, [id, reveal]);
  if (err || !app) return <div style={{ padding: 40, fontFamily: "Arial" }}>{err || "Loading..."}</div>;
  return (
    <div className="mx-auto max-w-[7.5in] bg-white px-4 py-6 font-sans text-gray-900">
      <style>{`@page{size:letter;margin:.5in} @media print{.noprint{display:none}}`}</style>
      <div className="noprint mb-4 flex items-center gap-3">
        <button onClick={() => window.print()} className="rounded-md bg-green-700 px-4 py-2 text-sm text-white">Print or save as PDF</button>
        <span className="text-xs text-gray-500">{reveal ? "Full numbers showing. Keep this copy secure." : "Numbers masked to the last 4."}</span>
      </div>
      <div className="mb-4 flex items-start justify-between border-b-2 border-gray-900 pb-3">
        <div><img src="/cd-logo.png" alt="C&D Printing and Packaging" style={{ width: 150 }} /><div className="mt-1 text-xs">12150 28th Street North, St. Petersburg, FL 33716 · 727-572-9999</div></div>
        <div className="text-right"><div className="text-xl font-bold">Credit Application</div><div className="text-sm">{app.customerName}</div><div className="text-xs text-gray-600">Received {app.submittedAt ? new Date(app.submittedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "-"} · sent by {app.sentBy || "-"}</div></div>
      </div>
      <CreditAppView app={app} legal />
    </div>
  );
}
