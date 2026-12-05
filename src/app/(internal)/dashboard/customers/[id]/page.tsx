"use client";

import { useParams } from "next/navigation";
import { useState, useEffect } from "react";
import Link from "next/link";
import {
  ArrowLeft, Loader2, Building2, Phone, MapPin, Mail,
  DollarSign, Package, FileText, User, Clock, Paperclip,
} from "lucide-react";
import { AttachmentPanel } from "@/components/attachments/attachment-panel";
import { CustomerTerms } from "@/components/customers/customer-terms";
import { CustomerArchive } from "@/components/customers/customer-archive";
import { CocSwitch } from "@/components/customers/coc-switch";
import { AsiSwitch } from "@/components/customers/asi-switch";
import { CustomerEdit } from "@/components/customers/customer-edit";
import { canSeeEstimating } from "@/lib/estimating-lab";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { formatCurrency, formatDate, getStatusColor, getStatusLabel } from "@/lib/utils";

interface CompanyDetail {
  id: string;
  name: string;
  industry: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  totalRevenue: number;
  totalJobs: number;
  activeJobs: number;
  totalOrders: number;
  totalQuotes: number;
  lastOrder?: string | null;
  jobs?: CustJob[];
  contacts: { id: string; name: string; email: string | null; phone: string | null; title: string | null }[];
  orders: { id: string; orderNumber: string; status: string; priority: string; dueDate: string | null; createdAt: string; totalAmount: number | null; jobs: { id: string; jobNumber: string; name: string; status: string; quantity: number }[] }[];
}

interface CustJob { id: string; jobNumber: string; name: string; quantity: number; price: number | null; entered: string | null; due: string | null; open: boolean; status: string }
const mdy = (d: string | null | undefined) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "2-digit", day: "2-digit", year: "2-digit" }) : "");

interface Quote {
  id: string;
  quoteNumber: string;
  productName: string;
  quantity: number;
  totalPrice: number;
  status: string;
  createdAt: string;
}

export default function CustomerDetailPage() {
  const params = useParams();
  const [company, setCompany] = useState<CompanyDetail | null>(null);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  // Estimating is walled off for everyone but owners and estimating (Benjy 11/18).
  const [estimating, setEstimating] = useState(false);
  useEffect(() => { fetch("/api/auth/session").then((r) => r.json()).then((d) => setEstimating(canSeeEstimating(d?.user?.role))).catch(() => {}); }, []);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!params.id) return;
    fetch(`/api/companies/${params.id}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.company) setCompany(d.company);
        if (d.quotes) setQuotes(d.quotes);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [params.id, reload]);

  if (loading) {
    return <div className="flex items-center justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-brand-600" /></div>;
  }

  if (!company) {
    return (
      <div className="space-y-6">
        <Link href="/dashboard/customers" className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700"><ArrowLeft className="h-4 w-4" /> Back to Customers</Link>
        <Card className="p-8 text-center"><p className="text-gray-400">Customer not found</p></Card>
      </div>
    );
  }

  const address = [company.address, company.city, company.state, company.zip].filter(Boolean).join(", ");

  return (
    <div className="space-y-6">
      <CustomerArchive companyId={String(params.id)} />
      <CocSwitch companyId={String(params.id)} />
      <AsiSwitch companyId={String(params.id)} />
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link href="/dashboard/customers" className="flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 hover:bg-gray-50 transition-colors">
            <ArrowLeft className="h-4 w-4 text-gray-600" />
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{company.name}</h1>
            <div className="flex items-center gap-2 mt-1">
              {company.industry && <Badge className="bg-gray-100 text-gray-600">{company.industry}</Badge>}
              {company.phone && <span className="text-sm text-gray-500">{company.phone}</span>}
            </div>
            <div className="mt-2"><CustomerTerms companyId={String(params.id)} /></div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <CustomerEdit companyId={String(params.id)} onSaved={() => setReload((n) => n + 1)} />
          {estimating && <Link href={`/dashboard/quotes/estimate`}>
            <Button className="gap-2"><DollarSign className="h-4 w-4" /> New Estimate</Button>
          </Link>}
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <Card className="p-4 text-center">
          <p className="text-2xl font-bold text-brand-600">{formatCurrency(company.totalRevenue)}</p>
          <p className="text-xs text-gray-500">Total Revenue</p>
        </Card>
        <Card className="p-4 text-center">
          <p className="text-2xl font-bold text-gray-900">{mdy(company.lastOrder) || "-"}</p>
          <p className="text-xs text-gray-500">Last order</p>
        </Card>
        <Card className="p-4 text-center">
          <p className="text-2xl font-bold text-gray-900">{company.totalJobs}</p>
          <p className="text-xs text-gray-500">Total Jobs</p>
        </Card>
        <Card className="p-4 text-center">
          <p className="text-2xl font-bold text-green-600">{company.activeJobs}</p>
          <p className="text-xs text-gray-500">Open jobs</p>
        </Card>
        <Card className="p-4 text-center">
          <p className="text-2xl font-bold text-blue-600">{company.totalQuotes}</p>
          <p className="text-xs text-gray-500">Quotes</p>
        </Card>
      </div>

      {/* Jobs: open ones, then the history, right under the numbers (Benjy 12/2/26) */}
      <CustomerJobs jobs={company.jobs || []} />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Company Info */}
        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><Building2 className="h-4 w-4 text-brand-600" /> Company Info</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {company.phone && (
              <div className="flex items-center gap-3">
                <Phone className="h-4 w-4 text-gray-400" />
                <span className="text-sm">{company.phone}</span>
              </div>
            )}
            {address && (
              <div className="flex items-center gap-3">
                <MapPin className="h-4 w-4 text-gray-400" />
                <span className="text-sm">{address}</span>
              </div>
            )}
            {company.industry && (
              <div className="flex items-center gap-3">
                <Building2 className="h-4 w-4 text-gray-400" />
                <span className="text-sm">{company.industry}</span>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Files — the customer's artwork/dielines on file, including anything
            attached back when they were still a lead (Benjy 8/5). Estimating
            and pre-press pull from here. */}
        <Card className="md:col-span-3">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2"><Paperclip className="h-4 w-4 text-brand-600" /> Files on file</CardTitle>
            <p className="text-xs text-gray-500">Artwork, dielines and specs for this customer — available on every quote and job we run for them.</p>
          </CardHeader>
          <CardContent>
            <AttachmentPanel compact scope={{ companyId: String(params.id) }} />
          </CardContent>
        </Card>

        {/* Contacts */}
        <Card className="md:col-span-2">
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><User className="h-4 w-4 text-brand-600" /> Contacts</CardTitle></CardHeader>
          <CardContent>
            {company.contacts.length > 0 ? (
              <div className="space-y-3">
                {company.contacts.map((c) => (
                  <div key={c.id} className="flex items-center justify-between py-2 px-3 bg-gray-50 rounded-lg">
                    <div>
                      <p className="text-sm font-medium text-gray-900">{c.name}</p>
                      {c.title && <p className="text-xs text-gray-500">{c.title}</p>}
                    </div>
                    <div className="text-right">
                      {c.email && <p className="text-xs text-gray-600">{c.email}</p>}
                      {c.phone && <p className="text-xs text-gray-500">{c.phone}</p>}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-gray-400">No contacts on file</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Quotes */}
      {estimating && quotes.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><FileText className="h-4 w-4 text-brand-600" /> Quotes</CardTitle></CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow><TableHead>Quote #</TableHead><TableHead>Product</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Total</TableHead><TableHead>Status</TableHead><TableHead>Date</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {quotes.map((q) => (
                  <TableRow key={q.id} className="cursor-pointer hover:bg-gray-50" onClick={() => window.location.href = `/dashboard/quotes/${q.id}`}>
                    <TableCell className="font-mono font-medium text-brand-600">{q.quoteNumber}</TableCell>
                    <TableCell>{q.productName}</TableCell>
                    <TableCell className="text-right">{q.quantity.toLocaleString()}</TableCell>
                    <TableCell className="text-right font-medium">{formatCurrency(q.totalPrice)}</TableCell>
                    <TableCell><Badge className={getStatusColor(q.status.toUpperCase())}>{getStatusLabel(q.status.toUpperCase())}</Badge></TableCell>
                    <TableCell className="text-gray-500">{formatDate(q.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Die Inventory */}
      <DieInventory customerName={company.name} />

      {/* Empty state */}
      {(company.jobs || []).length === 0 && quotes.length === 0 && (
        <Card className="p-8 text-center">
          <Clock className="h-10 w-10 text-gray-300 mx-auto mb-3" />
          <p className="text-gray-500">No orders or quotes yet for this customer</p>
          {estimating && <Link href="/dashboard/quotes/estimate"><Button className="mt-4 gap-2"><DollarSign className="h-4 w-4" /> Create First Estimate</Button></Link>}
        </Card>
      )}
    </div>
  );
}

function DieInventory({ customerName }: { customerName: string }) {
  const [dies, setDies] = useState<{ id: string; dieNumber: string; item: string | null; description: string | null; length: number | null; width: number | null; notes: string | null; dielineUrl?: string | null; dielineName?: string | null }[]>([]);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    fetch(`/api/dies?customer=${encodeURIComponent(customerName)}`)
      .then(r => r.json())
      .then(d => { setDies(d.dies || []); setTotal(d.total || 0); })
      .catch(() => {});
  }, [customerName]);

  if (dies.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Loader2 className="h-4 w-4 text-brand-600" style={{ animation: "none" }} />
          Cutting Dies ({total})
        </CardTitle>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Die #</TableHead>
              <TableHead>Item</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Size</TableHead>
              <TableHead>Notes</TableHead>
              <TableHead>Dieline</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {dies.map((die) => (
              <TableRow key={die.id}>
                <TableCell className="font-mono font-medium">{die.dieNumber}</TableCell>
                <TableCell>{die.item || "—"}</TableCell>
                <TableCell className="text-sm text-gray-600">{die.description || "—"}</TableCell>
                <TableCell className="text-sm">{die.length && die.width ? `${die.length} x ${die.width}` : "—"}</TableCell>
                <TableCell className="text-xs text-gray-500">{die.notes || "—"}</TableCell>
                <TableCell className="text-xs">
                  {die.dielineUrl ? (
                    <a href={die.dielineUrl} target="_blank" rel="noopener noreferrer" className="text-brand-600 hover:underline" title={die.dielineName || "Dieline PDF"}>PDF</a>
                  ) : <span className="text-gray-300">—</span>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}


// A customer's jobs in one compact table: open jobs first, then every past job, newest
// first. 15 rows show until "Show all"; the box searches job number and job name.
function CustomerJobs({ jobs }: { jobs: CustJob[] }) {
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  useEffect(() => { if (jobs.length && window.location.hash === "#jobs") document.getElementById("jobs")?.scrollIntoView({ block: "start" }); }, [jobs.length]);
  if (!jobs.length) return null;
  const open = jobs.filter((j) => j.open);
  const t = q.trim().toLowerCase();
  const past = jobs.filter((j) => !j.open && (!t || j.jobNumber.toLowerCase().includes(t) || (j.name || "").toLowerCase().includes(t)));
  const pastTotal = jobs.length - open.length;
  const shown = all || t ? past : past.slice(0, 15);
  const money = (n: number | null) => (n == null ? "-" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  const Table = ({ rows }: { rows: CustJob[] }) => (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-gray-100 text-left text-xs uppercase tracking-wide text-gray-500">
          <tr><th className="px-3 py-2">Job #</th><th className="px-3 py-2">Job</th><th className="px-3 py-2 text-right">Qty</th><th className="px-3 py-2">Entered</th><th className="px-3 py-2">Due</th><th className="px-3 py-2 text-right">Price</th><th className="px-3 py-2">Status</th></tr>
        </thead>
        <tbody>
          {rows.map((j) => (
            <tr key={j.id} className="border-b border-gray-50 hover:bg-gray-50">
              <td className="whitespace-nowrap px-3 py-1.5"><Link href={`/dashboard/jobs/${j.id}`} className="font-mono text-xs font-medium text-brand-700 hover:underline">{j.jobNumber}</Link></td>
              <td className="max-w-[420px] truncate px-3 py-1.5"><Link href={`/dashboard/jobs/${j.id}`} className="text-gray-900 hover:underline">{j.name}</Link></td>
              <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-gray-700">{(j.quantity || 0).toLocaleString()}</td>
              <td className="whitespace-nowrap px-3 py-1.5 text-gray-700">{mdy(j.entered)}</td>
              <td className="whitespace-nowrap px-3 py-1.5 text-gray-700">{mdy(j.due) || "-"}</td>
              <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-gray-700">{money(j.price)}</td>
              <td className="whitespace-nowrap px-3 py-1.5"><span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium text-gray-700">{j.status}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <Card id="jobs" className="scroll-mt-20">
      <CardHeader><CardTitle className="text-base flex items-center gap-2"><Package className="h-4 w-4 text-brand-600" /> Jobs</CardTitle></CardHeader>
      <CardContent className="space-y-5">
        <div>
          <p className="mb-1 text-sm font-semibold text-gray-900">Open jobs ({open.length})</p>
          {open.length ? <Table rows={open} /> : <p className="text-sm text-gray-500">No open jobs.</p>}
        </div>
        <div>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-gray-900">Past jobs ({pastTotal.toLocaleString()})</p>
            {pastTotal > 15 && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search job # or job name" aria-label="Search this customer's past jobs" className="h-8 w-64 rounded-md border border-gray-300 px-2 text-sm" />}
          </div>
          {pastTotal === 0 ? <p className="text-sm text-gray-500">No past jobs.</p> : past.length === 0 ? <p className="text-sm text-gray-500">No past jobs match.</p> : <Table rows={shown} />}
          {!all && !t && past.length > 15 && <button type="button" onClick={() => setAll(true)} className="mt-2 text-sm font-medium text-brand-700 hover:underline">Show all {past.length.toLocaleString()}</button>}
        </div>
      </CardContent>
    </Card>
  );
}
