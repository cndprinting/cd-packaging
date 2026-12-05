"use client";

// Edit customer details and contacts (Denise 12/5/26). CSR, accounting and management.
import { useEffect, useState } from "react";
import { Pencil, Plus, X, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Contact = { id?: string; name: string; email: string; phone: string; title: string; isPrimary: boolean; remove?: boolean };
type Info = { name: string; phone: string; website: string; industry: string; address: string; city: string; state: string; zip: string; customerNumber: string; contacts: Contact[] };

const s = (v: any) => (v === null || v === undefined ? "" : String(v));
const fromApi = (c: any): Info => ({
  name: s(c.name), phone: s(c.phone), website: s(c.website), industry: s(c.industry), address: s(c.address), city: s(c.city), state: s(c.state), zip: s(c.zip), customerNumber: s(c.customerNumber),
  contacts: (c.contacts || []).map((x: any) => ({ id: x.id, name: s(x.name), email: s(x.email), phone: s(x.phone), title: s(x.title), isPrimary: !!x.isPrimary })),
});

export function CustomerEdit({ companyId, onSaved }: { companyId: string; onSaved: () => void }) {
  const [canEdit, setCanEdit] = useState(false);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<Info | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { fetch(`/api/companies/${companyId}/info`).then((r) => r.json()).then((d) => setCanEdit(!!d.canEdit)).catch(() => {}); }, [companyId]);
  if (!canEdit) return null;

  const start = async () => {
    setErr(null); setOpen(true); setF(null);
    const d = await fetch(`/api/companies/${companyId}/info`).then((r) => r.json()).catch(() => null);
    if (d?.company) setF(fromApi(d.company)); else setErr("Could not load the customer");
  };
  const set = (k: keyof Info, v: string) => setF((x) => (x ? { ...x, [k]: v } : x));
  const setC = (i: number, patch: Partial<Contact>) => setF((x) => (x ? { ...x, contacts: x.contacts.map((c, j) => (j === i ? { ...c, ...patch } : patch.isPrimary ? { ...c, isPrimary: false } : c)) } : x));
  const save = async () => {
    if (!f) return;
    setBusy(true); setErr(null);
    try {
      const r = await fetch(`/api/companies/${companyId}/info`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
      const d = await r.json();
      if (!r.ok) { setErr(d.error || "Could not save"); return; }
      setOpen(false); onSaved();
    } catch { setErr("Could not save"); }
    finally { setBusy(false); }
  };

  const field = (k: keyof Info, label: string, cls = "", ph = "") => (
    <label className={`block text-sm ${cls}`}><span className="text-gray-600">{label}</span>
      <Input value={f ? (f[k] as string) : ""} onChange={(e) => set(k, e.target.value)} placeholder={ph} /></label>
  );

  return (
    <>
      <Button variant="outline" className="gap-2" onClick={start}><Pencil className="h-4 w-4" /> Edit customer</Button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => !busy && setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Edit customer" className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between"><h2 className="font-semibold text-gray-900">Edit customer</h2><button aria-label="Close" onClick={() => setOpen(false)}><X className="h-4 w-4 text-gray-400" /></button></div>
            {!f ? (
              <div className="py-10 text-center text-sm text-gray-500">{err || <Loader2 className="mx-auto h-5 w-5 animate-spin" />}</div>
            ) : (
              <div className="mt-3 space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  {field("name", "Company name", "col-span-2")}
                  {field("phone", "Phone")}
                  {field("customerNumber", "Customer # (FileMaker)")}
                  {field("website", "Website")}
                  {field("industry", "Industry")}
                  {field("address", "Street address", "col-span-2")}
                  {field("city", "City")}
                  <div className="grid grid-cols-2 gap-3">{field("state", "State", "", "FL")}{field("zip", "ZIP")}</div>
                </div>
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-sm font-medium text-gray-900">Contacts</span>
                    <button type="button" onClick={() => setF((x) => (x ? { ...x, contacts: [...x.contacts, { name: "", email: "", phone: "", title: "", isPrimary: x.contacts.filter((c) => !c.remove).length === 0 }] } : x))} className="inline-flex items-center gap-1 text-sm text-brand-600 hover:underline"><Plus className="h-3.5 w-3.5" /> Add contact</button>
                  </div>
                  {f.contacts.filter((c) => !c.remove).length === 0 && <p className="text-sm text-gray-500">No contacts yet.</p>}
                  <div className="space-y-2">
                    {f.contacts.map((c, i) => c.remove ? null : (
                      <div key={c.id || `new-${i}`} className="rounded-md border border-gray-200 p-2">
                        <div className="grid grid-cols-2 gap-2">
                          <Input aria-label="Contact name" value={c.name} onChange={(e) => setC(i, { name: e.target.value })} placeholder="Name" />
                          <Input aria-label="Contact title" value={c.title} onChange={(e) => setC(i, { title: e.target.value })} placeholder="Title (AP, buyer...)" />
                          <Input aria-label="Contact email" type="email" value={c.email} onChange={(e) => setC(i, { email: e.target.value })} placeholder="Email" />
                          <Input aria-label="Contact phone" value={c.phone} onChange={(e) => setC(i, { phone: e.target.value })} placeholder="Phone" />
                        </div>
                        <div className="mt-1.5 flex items-center justify-between text-xs">
                          <label className="inline-flex items-center gap-1.5 text-gray-600"><input type="radio" name="primary" checked={c.isPrimary} onChange={() => setC(i, { isPrimary: true })} /> Main contact (billing email on new invoices)</label>
                          <button type="button" onClick={() => setF((x) => (x ? { ...x, contacts: c.id ? x.contacts.map((y, j) => (j === i ? { ...y, remove: true, isPrimary: false } : y)) : x.contacts.filter((_, j) => j !== i) } : x))} className="text-red-600 hover:underline">Remove</button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <p className="text-xs text-gray-500">Invoices already sent keep the name and address they went out with.</p>
                {err && <p className="text-sm text-red-600">{err}</p>}
                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
                  <Button onClick={save} disabled={busy}>{busy ? "Saving..." : "Save"}</Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
