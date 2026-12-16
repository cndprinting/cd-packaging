"use client";

import { useState } from "react";
import { X, Loader2, Search } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { PAPER_KINDS, PAPER_TYPES } from "@/lib/paper-po";
import { itemNumber, type StockItem } from "@/lib/paper-stock";

// The Materials tab, laid out like Darrin's inventory sheet (12/16/26).
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-US", { timeZone: "UTC" }) : "—");
const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const typeLabel = (c: string | null) => (c ? (c.length <= 3 ? c.toUpperCase() : c[0].toUpperCase() + c.slice(1)) : "—");
// Items typed before the sheet fields existed carry the weight only in the name.
const desc = (m: StockItem) => m.description || m.name;
const matches = (m: StockItem, q: string) => {
  const hay = [m.sku, itemNumber(m.sku), m.name, m.weight, m.coating, m.category, m.size, (m.size || "").replace(/\s/g, "")].join(" ").toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
};
const bySheet = (a: StockItem, b: StockItem) =>
  (a.weight || "zzz").localeCompare(b.weight || "zzz", "en", { numeric: true }) || (a.coating || "zzz").localeCompare(b.coating || "zzz") ||
  (a.category || "zzz").localeCompare(b.category || "zzz") || (a.size || "zzz").localeCompare(b.size || "zzz", "en", { numeric: true }) || desc(a).localeCompare(desc(b));

export function PaperStockTable({ items, onEdit }: { items: StockItem[]; onEdit: (m: StockItem) => void }) {
  const [search, setSearch] = useState("");
  const q = search.trim();
  const shown = items.filter((m) => !q || matches(m, q)).sort(bySheet);
  const value = shown.reduce((s, m) => s + (m.onHand * (m.pricePerM || 0)) / 1000, 0);
  return (
    <>
      <div className="grid grid-cols-3 gap-4">
        <Card className="p-4 text-center"><p className="text-2xl font-bold text-gray-900">{items.length}</p><p className="text-xs text-gray-500">Total Materials</p></Card>
        <Card className="p-4 text-center"><p className="text-2xl font-bold text-red-600">{items.filter((m) => m.onHand <= 0).length}</p><p className="text-xs text-gray-500">None On Hand</p></Card>
        <Card className="p-4 text-center"><p className="text-2xl font-bold text-amber-600">{items.filter((m) => m.onHand > 0 && m.isLow).length}</p><p className="text-xs text-gray-500">Low Stock</p></Card>
      </div>
      <Card className="p-4">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <Input placeholder="Search item number, description, weight, size..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </div>
      </Card>
      <Card>
        <Table className="[&_td]:px-2.5 [&_th]:px-2.5 [&_td]:py-2 [&_th]:whitespace-nowrap">
          <TableHeader><TableRow>
            <TableHead>Item</TableHead><TableHead>WGT</TableHead><TableHead>C/?/S</TableHead><TableHead>Cv/TXT</TableHead><TableHead>Size</TableHead><TableHead>Description</TableHead>
            <TableHead className="text-right">On Hand</TableHead><TableHead className="text-right">Price/M</TableHead><TableHead className="text-right">Total</TableHead><TableHead>Date</TableHead>
            <TableHead className="text-right">Allocated</TableHead><TableHead className="text-right">Available</TableHead><TableHead>Status</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {shown.map((m) => (
              <TableRow key={m.id} onClick={() => onEdit(m)} title="Click to edit or add sheets" className={`cursor-pointer whitespace-nowrap ${m.onHand > 0 && m.isLow ? "bg-amber-50 hover:bg-amber-100" : "hover:bg-gray-50"}`}>
                <TableCell className="font-mono text-xs text-brand-700">{itemNumber(m.sku) || "—"}</TableCell>
                <TableCell>{m.weight || "—"}</TableCell>
                <TableCell>{m.coating || "—"}</TableCell>
                <TableCell>{typeLabel(m.category)}</TableCell>
                <TableCell>{m.size || "—"}</TableCell>
                <TableCell className="font-medium whitespace-normal min-w-[180px]">{desc(m)}</TableCell>
                <TableCell className={`text-right font-semibold ${m.onHand < 0 ? "text-red-600" : ""}`}>{m.onHand.toLocaleString()}</TableCell>
                <TableCell className="text-right">{m.pricePerM != null ? money(m.pricePerM) : "—"}</TableCell>
                <TableCell className="text-right">{m.pricePerM != null ? money((m.onHand * m.pricePerM) / 1000) : "—"}</TableCell>
                <TableCell>{day(m.stockDate)}</TableCell>
                <TableCell className="text-right text-gray-500">{m.allocated.toLocaleString()}</TableCell>
                <TableCell className="text-right">{m.available.toLocaleString()}</TableCell>
                <TableCell>{m.onHand <= 0 ? <Badge className="bg-gray-100 text-gray-600">None</Badge> : m.isLow ? <Badge className="bg-amber-100 text-amber-700">Low</Badge> : <Badge variant="success">In Stock</Badge>}</TableCell>
              </TableRow>
            ))}
            {shown.length === 0 && <TableRow><TableCell colSpan={13} className="text-center py-12 text-gray-400">{q ? `Nothing matches "${q}"` : "No materials yet"}</TableCell></TableRow>}
          </TableBody>
        </Table>
        <p className="text-xs text-gray-500 px-4 py-3 border-t">On Hand = Available - Allocated. Value of the {shown.length} items shown: {money(value)}</p>
      </Card>
    </>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label={title} className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4"><h2 className="text-lg font-semibold">{title}</h2><button type="button" aria-label="Close" onClick={onClose}><X className="h-5 w-5 text-gray-400" /></button></div>
        {children}
      </div>
    </div>
  );
}
function F({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="block text-sm font-medium text-gray-700 mb-1">{label}</span>{children}</label>;
}
const Err = ({ text }: { text: string }) => (text ? <div role="alert" className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg p-3">{text}</div> : null);
function Buttons({ busy, label, onClose }: { busy: boolean; label: string; onClose: () => void }) {
  return <div className="flex gap-2"><Button type="button" variant="outline" className="flex-1" onClick={onClose}>Cancel</Button><Button type="submit" className="flex-1" disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : label}</Button></div>;
}
async function send(url: string, method: string, body: unknown): Promise<string> {
  try {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (r.ok) return "";
    return (await r.json().catch(() => null))?.error || "Could not save.";
  } catch { return "Could not reach Godzilla. Try again."; }
}

/** item = null adds a new one. */
export function StockForm({ item, items, onClose, onSaved }: { item: StockItem | null; items: StockItem[]; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({
    sku: item?.sku || "", description: item ? desc(item) : "", weight: item?.weight || "", coating: item?.coating || "", category: item ? item.category || "" : "board", size: item?.size || "",
    pricePerM: item?.pricePerM != null ? String(item.pricePerM) : "", stockDate: item ? item.stockDate?.slice(0, 10) || "" : today(), available: item ? String(item.available) : "", addSheets: "", unit: item?.unit || "sheets",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((p) => ({ ...p, [k]: e.target.value }));
  const same = !item && form.description.trim().length >= 3 ? items.filter((m) => m.name.toLowerCase().includes(form.description.trim().toLowerCase())).slice(0, 4) : [];
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    // Only send Available when it was changed, so a paper entry made meanwhile is not overwritten.
    const { available, ...rest } = form;
    const err = await send(item ? `/api/materials/${item.id}` : "/api/materials", item ? "PATCH" : "POST", item && available === String(item.available) ? rest : form);
    setBusy(false);
    if (err) return setError(err);
    onSaved();
    onClose();
  };
  return (
    <Modal title={item ? `Edit ${item.sku || "material"}` : "Add Material"} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Err text={error} />
        <F label="Description *"><Input value={form.description} onChange={set("description")} placeholder="e.g. Stallion C/2/S White" autoFocus={!item} /></F>
        {same.length > 0 && <div className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-700"><p className="font-medium text-amber-800">Already in inventory:</p>{same.map((m) => <p key={m.id}>{m.name} {m.size} ({m.sku || "no item #"})</p>)}</div>}
        <div className="grid grid-cols-3 gap-4">
          <F label="Weight"><Input value={form.weight} onChange={set("weight")} placeholder="18pt, 100lb" /></F>
          <F label="Coating"><Input value={form.coating} onChange={set("coating")} list="stock-kinds" /></F>
          <F label="Type"><Input value={form.category} onChange={set("category")} list="stock-types" /></F>
        </div>
        <datalist id="stock-kinds">{PAPER_KINDS.map((k) => <option key={k} value={k} />)}</datalist>
        <datalist id="stock-types">{PAPER_TYPES.map((k) => <option key={k} value={k} />)}</datalist>
        <div className="grid grid-cols-2 gap-4">
          <F label="Size"><Input value={form.size} onChange={set("size")} placeholder="20 x 26" /></F>
          <F label="Item #"><Input value={form.sku} onChange={set("sku")} placeholder="374" /></F>
        </div>
        <div className="grid grid-cols-3 gap-4">
          <F label="Price per M ($)"><Input inputMode="decimal" value={form.pricePerM} onChange={set("pricePerM")} placeholder="212.00" /></F>
          <F label="Date added"><Input type="date" value={form.stockDate} onChange={set("stockDate")} /></F>
          <F label="Unit"><Input value={form.unit} onChange={set("unit")} /></F>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <F label="Available (total sheets added)"><Input inputMode="numeric" value={form.available} onChange={set("available")} placeholder="1,000" /></F>
          {item && <F label="Add sheets"><Input inputMode="numeric" value={form.addSheets} onChange={(e) => setForm((p) => ({ ...p, addSheets: e.target.value, stockDate: e.target.value && !p.addSheets ? today() : p.stockDate }))} placeholder="New paper that came in" /></F>}
        </div>
        {item && <p className="text-xs text-gray-500">Allocated {item.allocated.toLocaleString()}, On Hand {item.onHand.toLocaleString()}. Allocated changes when paper is used on a job.</p>}
        <Buttons busy={busy} label={item ? "Save" : "Add Material"} onClose={onClose} />
      </form>
    </Modal>
  );
}

/** Paper used on a job: Darrin's "INV Paper OUT" form. */
export function UsePaperForm({ items, onClose, onSaved }: { items: StockItem[]; onClose: () => void; onSaved: () => void }) {
  const [picked, setPicked] = useState<StockItem | null>(null);
  const [find, setFind] = useState("");
  const [form, setForm] = useState({ jobNumber: "", sheets: "", date: today() });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const q = find.trim();
  // An exact item number comes first: typing 37 should not bury item 37 under 370 to 379.
  const found = q ? items.filter((m) => matches(m, q)).sort((a, b) => Number(itemNumber(b.sku) === q) - Number(itemNumber(a.sku) === q) || bySheet(a, b)).slice(0, 8) : [];
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!picked) return setError("Pick the paper.");
    setBusy(true);
    const err = await send("/api/paper-usage", "POST", { ...form, materialId: picked.id });
    setBusy(false);
    if (err) return setError(err);
    onSaved();
    onClose();
  };
  return (
    <Modal title="Use Paper" onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Err text={error} />
        {picked ? (
          <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm flex justify-between gap-3">
            <div><p className="font-medium">{picked.sku} {desc(picked)}</p><p className="text-gray-500">{[picked.weight, picked.coating, typeLabel(picked.category), picked.size].filter(Boolean).join(", ")}</p><p>{picked.onHand.toLocaleString()} {picked.unit} on hand</p></div>
            <button type="button" className="text-brand-700 text-xs hover:underline" onClick={() => setPicked(null)}>Change</button>
          </div>
        ) : (
          <div>
            <F label="Paper"><Input autoFocus value={find} onChange={(e) => setFind(e.target.value)} placeholder="Item number, or part of the description" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (found.length) setPicked(found[0]); } }} /></F>
            {q && <div className="mt-1 rounded-lg border divide-y text-sm">
              {found.map((m) => <button type="button" key={m.id} onClick={() => setPicked(m)} className="block w-full text-left px-3 py-2 hover:bg-gray-50"><span className="font-mono text-xs text-brand-700">{itemNumber(m.sku)}</span> {desc(m)} <span className="text-gray-500">{[m.weight, m.coating, m.size].filter(Boolean).join(", ")}, {m.onHand.toLocaleString()} on hand</span></button>)}
              {!found.length && <p className="px-3 py-2 text-gray-500">No match</p>}
            </div>}
          </div>
        )}
        <div className="grid grid-cols-3 gap-4">
          <F label="Job #"><Input key={picked?.id || "none"} autoFocus={!!picked} value={form.jobNumber} onChange={(e) => setForm((p) => ({ ...p, jobNumber: e.target.value }))} /></F>
          <F label="Sheets used"><Input inputMode="numeric" value={form.sheets} onChange={(e) => setForm((p) => ({ ...p, sheets: e.target.value }))} /></F>
          <F label="Date"><Input type="date" value={form.date} onChange={(e) => setForm((p) => ({ ...p, date: e.target.value }))} /></F>
        </div>
        <Buttons busy={busy} label="Save" onClose={onClose} />
      </form>
    </Modal>
  );
}
