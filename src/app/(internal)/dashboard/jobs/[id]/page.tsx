"use client";

import { RoutingPanel, WipBar } from "@/components/jobs/routing-panel";
import { TicketDetails, BinderyLines } from "@/components/jobs/ticket-details";
import { ReorderDialog } from "@/components/jobs/reorder-dialog";
import { useParams, useRouter } from "next/navigation";
import { JobPaymentPanel } from "@/components/jobs/job-payment-panel";
import { SendToProduction } from "@/components/jobs/send-to-production";
import { JobPurchaseOrders } from "@/components/jobs/job-pos";
// Darrin's exact presses (lib/routing ROUTE_PRESSES; not imported here, it pulls in the DB client).
const DARRIN_PRESS: Record<string, string> = { "KOM-0153": "29Old (0153)", "KOM-0172": "29New (0172)", Ricoh: "Ricoh", Glue: "Glue" };
import { uploadFile as uploadToBlob } from "@/lib/upload-client";
import Link from "next/link";
import { useState, useEffect, useCallback } from "react";
import {
  ArrowLeft, CheckCircle, Calendar, Truck, MessageSquare,
  ShieldCheck, FileImage, Loader2, ChevronRight, ChevronDown, Pencil, X, Check,
  Trash2, Archive, Users, Layers, Printer, Scissors,
  DollarSign, Info, Plus, Send, CircleAlert, FileCheck, Copy, Paperclip,
} from "lucide-react";
import { AttachmentPanel } from "@/components/attachments/attachment-panel";
import { RichTextBox } from "@/components/ui/rich-text-box";
import { demoJobs, PRODUCT_TYPES } from "@/lib/demo-data";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  getStatusColor, getStatusLabel, getPriorityColor, formatDate, formatNumber,
} from "@/lib/utils";
import { getStageGroupMeta } from "@/lib/stage-groups";
import { upShown } from "@/lib/number-up";

// ---------------------------------------------------------------------------
// Stage definitions
// ---------------------------------------------------------------------------
const STAGES_FOLDING_CARTON = [
  "ARTWORK_RECEIVED","STRUCTURAL_DESIGN","PROOFING","CUSTOMER_APPROVAL",
  "PREPRESS","PLATING","MATERIALS_ORDERED","MATERIALS_RECEIVED","SCHEDULED",
  "PRINTING","COATING_FINISHING","DIE_CUTTING","GLUING_FOLDING","QA","PACKED","SHIPPED","DELIVERED","INVOICED",
];
const STAGES_COMMERCIAL_PRINT = [
  "ARTWORK_RECEIVED","PROOFING","CUSTOMER_APPROVAL",
  "PREPRESS","MATERIALS_ORDERED","MATERIALS_RECEIVED","SCHEDULED",
  "PRINTING","COATING_FINISHING","QA","PACKED","SHIPPED","DELIVERED","INVOICED",
];

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
interface JobData {
  id: string;
  jobNumber: string;
  orderId: string;
  orderNumber: string;
  name: string;
  description?: string;
  estimateSpecs?: string;
  companyId: string;
  companyName: string;
  status: string;
  priority: string;
  quantity: number;
  dueDate: string;
  csrName: string;
  salesRepName: string;
  productionOwnerName: string;
  isLate: boolean;
  isBlocked: boolean;
  blockerReason?: string;
  proofStatus?: string;
  productType?: string;
  // Extended job-ticket fields
  jobType?: string;
  subStatus?: string;
  contactName?: string;
  customerPO?: string;
  estimateNumber?: string;
  repName?: string;
  numPages?: number;
  proofDate?: string;
  enteredDate?: string;
  pressCheck?: boolean;
  stockDescription?: string;
  stockMaterialId?: string | null;
  fscCertified?: boolean;
  blanketNumber?: string;
  dieNumber?: string;
  paperSource?: string;
  flatSizeWidth?: number;
  flatSizeHeight?: number;
  finishedWidth?: number;
  finishedHeight?: number;
  inkFront?: string;
  inkBack?: string;
  varnish?: string;
  softCover?: boolean;
  plusCover?: boolean;
  hasBleeds?: boolean;
  pressAssignment?: string;
  ledInk?: boolean;
  pressFormat?: string;
  imposition?: string;
  numberUp?: number;
  upText?: string | null;
  runningSize?: string;
  makeReadyCount?: number;
  firstPassCount?: number;
  finalPressCount?: number;
  pressmanInitials?: string;
  pressNotes?: string;
  paymentNotes?: string;
  prepressNotes?: string;
  preflightReport?: string;
  generalNotes?: string;
  invoiceInstructions?: string;
  binderyScore?: boolean;
  binderyPerf?: boolean;
  binderyDrill?: boolean;
  binderyPad?: boolean;
  binderyFold?: boolean;
  binderyCount?: boolean;
  binderyStitch?: boolean;
  binderyCollate?: boolean;
  binderyPockets?: boolean;
  binderyGlue?: boolean;
  binderyWrap?: boolean;
  binderyOther?: boolean;
  binderyNotes?: string;
  deliveryQty?: number;
  packaging?: string;
  deliveryTo?: string;
  samplesRequired?: boolean;
  samplesTo?: string;
  samplesChecked?: boolean;
  aaCharges?: number;
  vendorInfo?: string;
  archivedAt?: string | null;
  archivedBy?: string | null;
  archivedReason?: string | null;
}

// ---------------------------------------------------------------------------
// Job type options
// ---------------------------------------------------------------------------
const JOB_TYPE_OPTIONS = [
  { value: "NEW_ORDER", label: "New Order" },
  { value: "EXACT_REPRINT", label: "Exact Reprint" },
  { value: "REPRINT_WITH_CHANGES", label: "Reprint with Changes" },
  { value: "REPRINT_NEW_FILE", label: "Reprint New File" },
];

const JOB_TYPE_COLORS: Record<string, string> = {
  NEW_ORDER: "bg-blue-100 text-blue-700",
  EXACT_REPRINT: "bg-green-100 text-green-700",
  REPRINT_WITH_CHANGES: "bg-amber-100 text-amber-700",
  REPRINT_NEW_FILE: "bg-purple-100 text-purple-700",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
// CollapsibleCard — Mike Metroka 5/1/26: most ticket panes should default
// to collapsed so the screen isn't a wall of fields. Click the header to
// expand/collapse. `summary` shows in the header when collapsed (e.g. the
// customer name on the Customer Info pane) so users get a glance without
// expanding.
function CollapsibleCard({
  title, icon, defaultOpen = true, summary, children, className = "",
}: {
  title: React.ReactNode;
  icon?: React.ReactNode;
  defaultOpen?: boolean;
  summary?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Card className={className}>
      <CardHeader
        className="cursor-pointer select-none hover:bg-gray-50/50 transition-colors"
        onClick={() => setOpen((v) => !v)}
      >
        <div className="flex items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2">{icon}{title}</CardTitle>
          <div className="flex items-center gap-3 flex-wrap justify-end">
            {!open && summary && (
              <span className="text-xs text-gray-600 truncate max-w-md">{summary}</span>
            )}
            {open ? <ChevronDown className="h-4 w-4 text-gray-400 shrink-0" /> : <ChevronRight className="h-4 w-4 text-gray-400 shrink-0" />}
          </div>
        </div>
      </CardHeader>
      {open && <CardContent>{children}</CardContent>}
    </Card>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <label className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">{children}</label>;
}

function Checkbox({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 cursor-pointer select-none text-sm text-gray-700">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
      />
      {label}
    </label>
  );
}

// ---------------------------------------------------------------------------
// Main page component
// ---------------------------------------------------------------------------
export default function JobDetailPage() {
  const params = useParams();
  const router = useRouter();
  const jobId = params.id as string;
  // Shipping logins without edit rights (Caden) see the clean ticket instead (Shayla 12/7/26).
  useEffect(() => { fetch("/api/auth/session").then((r) => r.json()).then((d) => { if (d.user?.ticketViewOnly) router.replace(`/dashboard/jobs/${jobId}/print`); }).catch(() => {}); }, [jobId, router]);

  const [job, setJob] = useState<JobData | null>(null);
  // Stock rows are edited in TicketDetails; keep the paper check below in step (Darrin 12/14/26).
  useEffect(() => {
    const on = (e: Event) => setJob((j) => (j ? ({ ...j, stockLines: (e as CustomEvent).detail } as JobData) : j));
    window.addEventListener("gz:stock-lines", on);
    return () => window.removeEventListener("gz:stock-lines", on);
  }, []);
  const [quoteRequest, setQuoteRequest] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [advancing, setAdvancing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [archiveReason, setArchiveReason] = useState("");
  const [coBusy, setCoBusy] = useState(false);
  const [reorderOpen, setReorderOpen] = useState(false);
  const [showStages, setShowStages] = useState(false);
  const [showStageDetail, setShowStageDetail] = useState(false);
  const [feedback, setFeedback] = useState<{ msg: string; type: "success" | "error" } | null>(null);
  const [editForm, setEditForm] = useState({ name: "", description: "", quantity: "", dueDate: "", priority: "NORMAL" });

  // Lookup data for dropdowns
  const [employees, setEmployees] = useState<{ id: string; name: string; role: string }[]>([]);
  // CSR writes the ticket as Komori or Digital (Carrie 12/1); Darrin picks the exact press in routing.
  const pressOptions = (cur?: string) => {
    const base = [{ value: "", label: "Select press..." }, { value: "KOM", label: "Komori" }, { value: "DIG", label: "Digital" }, { value: "SeCap", label: "SeCap" }, { value: "Inserter", label: "Inserter" }, { value: "Ltr Press", label: "Letterpress" }];
    if (cur && !base.some((o) => o.value === cur)) base.push({ value: cur, label: `${/^KOM-/.test(cur) ? "Komori · " : ""}${DARRIN_PRESS[cur] || cur} (set by Darrin)` });
    return base;
  };
  const [dbPresses, setDbPresses] = useState<{ id: string; name: string; costPerHour: number }[]>([]);
  const [dbMaterials, setDbMaterials] = useState<{ id: string; name: string; sku: string | null; size?: string | null; onHand?: number; allocated?: number; available?: number; unit?: string; isShort?: boolean; isLow?: boolean }[]>([]);

  useEffect(() => {
    fetch("/api/users?ticket=1").then(r => r.json()).then(d => { if (d.users) setEmployees(d.users); }).catch(() => {});
    fetch("/api/plant-standards").then(r => r.json()).then(d => { if (d.presses) setDbPresses(d.presses); }).catch(() => {});
    fetch("/api/materials").then(r => r.json()).then(d => { if (d.materials) setDbMaterials(d.materials); }).catch(() => {});
  }, []);

  // Purchases state

  // Save a single field to the API
  const saveField = useCallback(
    (field: string, value: unknown) =>
      fetch(`/api/jobs/${jobId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: value }),
      }).catch(() => {}),
    [jobId],
  );

  // Flash a brief feedback message
  const flash = useCallback((msg: string, type: "success" | "error" = "success") => {
    setFeedback({ msg, type });
    setTimeout(() => setFeedback(null), 3000);
  }, []);

  // -----------------------------------------------------------------------
  // Fetch job
  // -----------------------------------------------------------------------
  useEffect(() => {
    async function fetchJob() {
      try {
        const res = await fetch(`/api/jobs/${jobId}`);
        const data = await res.json();
        if (res.ok && data.job) {
          const j = data.job;
          const formatted: JobData = {
            id: j.id,
            jobNumber: j.jobNumber,
            orderId: j.orderId || j.order?.id || "",
            orderNumber: j.orderNumber || j.order?.orderNumber || "",
            name: j.name,
            description: j.description || "",
            estimateSpecs: j.estimateSpecs || "",
            companyId: j.companyId || j.order?.companyId || "",
            companyName: j.companyName || j.order?.company?.name || "",
            status: j.status,
            priority: j.priority,
            quantity: j.quantity,
            stockLines: Array.isArray(j.stockLines) ? j.stockLines : [], // paper check reads the sheet count (Darrin 12/14/26)
            dueDate: j.dueDate ? (typeof j.dueDate === "string" ? j.dueDate.split("T")[0] : new Date(j.dueDate).toISOString().split("T")[0]) : "",
            csrName: j.csrName || j.csr?.name || "Unassigned",
            salesRepName: j.salesRepName || j.salesRep?.name || "Unassigned",
            productionOwnerName: j.productionOwnerName || j.productionOwner?.name || "Unassigned",
            isLate: j.isLate || false,
            isBlocked: j.isBlocked || false,
            blockerReason: j.blockerReason,
            proofStatus: j.proofStatus,
            productType: j.productType,
            jobType: j.jobType || "NEW_ORDER",
            subStatus: j.subStatus || "",
            contactName: j.contactName || "",
            customerPO: j.customerPO || "",
            estimateNumber: j.estimateNumber || "",
            repName: j.repName || "",
            numPages: j.numPages || 0,
            proofDate: j.proofDate ? (typeof j.proofDate === "string" ? j.proofDate.split("T")[0] : new Date(j.proofDate).toISOString().split("T")[0]) : "",
            enteredDate: j.enteredDate ? (typeof j.enteredDate === "string" ? j.enteredDate.split("T")[0] : new Date(j.enteredDate).toISOString().split("T")[0]) : j.createdAt ? new Date(j.createdAt).toISOString().split("T")[0] : "",
            pressCheck: j.pressCheck || false,
            stockDescription: j.stockDescription || "",
            stockMaterialId: j.stockMaterialId || null,
            fscCertified: j.fscCertified || false,
            blanketNumber: j.blanketNumber || "",
            dieNumber: j.dieNumber || "",
            paperSource: j.paperSource || "on_hand",
            flatSizeWidth: j.flatSizeWidth || 0,
            flatSizeHeight: j.flatSizeHeight || 0,
            finishedWidth: j.finishedWidth || 0,
            finishedHeight: j.finishedHeight || 0,
            inkFront: j.inkFront || "",
            inkBack: j.inkBack || "",
            varnish: j.varnish || "",
            softCover: j.softCover || false,
            plusCover: j.plusCover || false,
            hasBleeds: j.hasBleeds || false,
            pressAssignment: j.pressAssignment || "",
            ledInk: j.ledInk || false,
            pressFormat: j.pressFormat || "",
            imposition: j.imposition || "",
            numberUp: j.numberUp || 0, upText: j.upText ?? null,
            runningSize: j.runningSize || "",
            makeReadyCount: j.makeReadyCount || 0,
            firstPassCount: j.firstPassCount || 0,
            finalPressCount: j.finalPressCount || 0,
            pressmanInitials: j.pressmanInitials || "",
            pressNotes: j.pressNotes || "",
            paymentNotes: j.paymentNotes || "",
            prepressNotes: j.prepressNotes || "",
            preflightReport: j.preflightReport || "",
            archivedAt: j.archivedAt || null, archivedBy: j.archivedBy || null, archivedReason: j.archivedReason || null,
            generalNotes: j.generalNotes || "",
            invoiceInstructions: j.invoiceInstructions || "",
            binderyScore: j.binderyScore || false,
            binderyPerf: j.binderyPerf || false,
            binderyDrill: j.binderyDrill || false,
            binderyPad: j.binderyPad || false,
            binderyFold: j.binderyFold || false,
            binderyCount: j.binderyCount || false,
            binderyStitch: j.binderyStitch || false,
            binderyCollate: j.binderyCollate || false,
            binderyPockets: j.binderyPockets || false,
            binderyGlue: j.binderyGlue || false,
            binderyWrap: j.binderyWrap || false,
            binderyOther: j.binderyOther || false,
            binderyNotes: j.binderyNotes || "",
            deliveryQty: j.deliveryQty || j.quantity || 0,
            packaging: j.deliveryPackaging || j.packaging || "",
            deliveryTo: j.deliveryTo || "",
            samplesRequired: j.samplesRequired || false,
            samplesTo: j.samplesTo || "",
            samplesChecked: j.samplesChecked || false,
            aaCharges: j.aaCharges || 0,
            vendorInfo: j.vendorInfo || "",
            quotedPrice: j.quotedPrice || 0,
            estimatedCost: j.estimatedCost || 0,
            fmHistory: j.source === "filemaker" && j.status === "INVOICED",
            fmEntered: j.enteredDate || null,
            // Versions were dropped here, so saved lines never showed on the page (Carrie 12/8/26).
            lineItems: Array.isArray(j.lineItems) ? j.lineItems : [],
          } as any;
          setJob(formatted);
          if (data.quoteRequest) setQuoteRequest(data.quoteRequest);
          setEditForm({ name: formatted.name, description: formatted.description || "", quantity: String(formatted.quantity), dueDate: formatted.dueDate, priority: formatted.priority });
          setLoading(false);
          return;
        }
      } catch { /* fall through to demo */ }

      // Fallback to demo data
      const found = demoJobs.find((j) => j.id === jobId);
      if (found) {
        setJob({
          ...found,
          status: found.status as string,
          priority: found.priority as string,
          jobType: "NEW_ORDER",
          contactName: "",
          customerPO: "",
          estimateNumber: "",
          repName: "",
          numPages: 0,
          proofDate: "",
          enteredDate: new Date().toISOString().split("T")[0],
          pressCheck: false,
          stockDescription: "",
          fscCertified: false,
          blanketNumber: "",
          dieNumber: "",
          paperSource: "on_hand",
          flatSizeWidth: 0,
          flatSizeHeight: 0,
          finishedWidth: 0,
          finishedHeight: 0,
          inkFront: "",
          inkBack: "",
          varnish: "",
          softCover: false,
          plusCover: false,
          hasBleeds: false,
          pressAssignment: "",
          ledInk: false,
          pressFormat: "",
          imposition: "",
          numberUp: 0,
          runningSize: "",
          makeReadyCount: 0,
          firstPassCount: 0,
          finalPressCount: 0,
          pressmanInitials: "",
          pressNotes: "",
          paymentNotes: "",
          prepressNotes: "",
          binderyScore: false,
          binderyPerf: false,
          binderyDrill: false,
          binderyPad: false,
          binderyFold: false,
          binderyCount: false,
          binderyStitch: false,
          binderyCollate: false,
          binderyPockets: false,
          binderyGlue: false,
          binderyWrap: false,
          binderyOther: false,
          binderyNotes: "",
          deliveryQty: found.quantity,
          packaging: "",
          deliveryTo: "",
          samplesRequired: false,
          samplesTo: "",
          samplesChecked: false,
          aaCharges: 0,
          vendorInfo: "",
        });
        setEditForm({ name: found.name, description: found.description || "", quantity: String(found.quantity), dueDate: found.dueDate, priority: found.priority });
      }
      setLoading(false);
    }
    fetchJob();
  }, [jobId]);

  // -----------------------------------------------------------------------
  // Loading / Not found
  // -----------------------------------------------------------------------
  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-brand-600" />
      </div>
    );
  }

  if (!job) {
    return (
      <div className="text-center py-12">
        <h2 className="text-xl font-semibold text-gray-900">Job not found</h2>
        <Link href="/dashboard/jobs">
          <Button variant="outline" className="mt-4">
            <ArrowLeft className="h-4 w-4 mr-2" />Back to Jobs
          </Button>
        </Link>
      </div>
    );
  }

  // -----------------------------------------------------------------------
  // Derived values
  // -----------------------------------------------------------------------
  const STAGES = job.productType === "COMMERCIAL_PRINT" ? STAGES_COMMERCIAL_PRINT : STAGES_FOLDING_CARTON;
  const currentStageIndex = STAGES.indexOf(job.status);

  // Helpers to update local state + persist
  // The inventory item on this job. The same paper comes in several sizes under one name, so a name
  // alone only counts when a single item has it; otherwise someone has to pick the size.
  const stockNamed = job?.stockDescription ? dbMaterials.filter((m) => m.name === job.stockDescription) : [];
  const stockPicked = dbMaterials.find((m) => m.id === job?.stockMaterialId) ?? (stockNamed.length === 1 ? stockNamed[0] : undefined);
  const pickStock = async (id: string) => {
    const m = dbMaterials.find((x) => x.id === id);
    if (!m && id) return;
    const before = job;
    setJob((prev) => (prev ? { ...prev, stockMaterialId: m?.id ?? null, stockDescription: m?.name ?? "" } : prev));
    const res = await saveField(m ? "stockMaterialId" : "stockDescription", m ? m.id : "");
    if (!res || !res.ok) {
      setJob((prev) => (prev ? { ...prev, stockMaterialId: before?.stockMaterialId ?? null, stockDescription: before?.stockDescription ?? "" } : prev));
      flash("The paper did not save. Try again.", "error");
    }
  };

  const updateJobField = (field: string, value: unknown) => {
    setJob((prev) => (prev ? { ...prev, [field]: value } : prev));
    saveField(field, value);
  };

  // -----------------------------------------------------------------------
  // Handlers
  // -----------------------------------------------------------------------
  const handleAdvance = async () => {
    setAdvancing(true);
    try {
      const res = await fetch(`/api/jobs/${jobId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "advance" }) });
      if (res.ok) {
        const nextStatus = STAGES[currentStageIndex + 1];
        if (nextStatus) { setJob({ ...job, status: nextStatus }); flash(`Advanced to ${getStatusLabel(nextStatus)}`); }
      } else {
        const nextStatus = STAGES[currentStageIndex + 1];
        if (nextStatus) { setJob({ ...job, status: nextStatus }); flash(`Advanced to ${getStatusLabel(nextStatus)} (demo)`); }
      }
    } catch {
      const nextStatus = STAGES[currentStageIndex + 1];
      if (nextStatus) { setJob({ ...job, status: nextStatus }); flash(`Advanced to ${getStatusLabel(nextStatus)} (demo)`); }
    }
    setAdvancing(false);
  };

  const handleSaveEdit = async () => {
    setSaving(true);
    try {
      await fetch(`/api/jobs/${jobId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(editForm) });
    } catch { /* ok */ }
    setJob({ ...job, name: editForm.name, quantity: parseInt(editForm.quantity) || job.quantity, dueDate: editForm.dueDate || job.dueDate, priority: editForm.priority });
    setEditing(false);
    setSaving(false);
    flash("Job updated");
  };

  // Cancel & archive (Suzanne 12/4/26): nothing is deleted; the ticket stays in Previous Jobs.
  const handleDelete = async () => {
    setDeleting(true);
    try {
      const r = await fetch(`/api/jobs/${jobId}/archive`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason: archiveReason }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { alert(d.error || "Could not cancel the ticket"); setDeleting(false); return; }
    } catch { setDeleting(false); return; }
    setDeleting(false);
    router.push("/dashboard/jobs");
  };
  const handleRestore = async () => {
    const r = await fetch(`/api/jobs/${jobId}/archive`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ restore: true }) });
    if (r.ok) setJob((p) => (p ? { ...p, archivedAt: null, archivedBy: null, archivedReason: null } : p));
    else alert((await r.json().catch(() => ({}))).error || "Could not restore it");
  };

  const jobTypeLabel = JOB_TYPE_OPTIONS.find((o) => o.value === job.jobType)?.label || "New Order";
  const jobTypeColor = JOB_TYPE_COLORS[job.jobType || "NEW_ORDER"] || JOB_TYPE_COLORS.NEW_ORDER;

  // =======================================================================
  // RENDER
  // =======================================================================
  return (
    <div className="space-y-6 max-w-[1400px] mx-auto">
      {/* Feedback toast */}
      {feedback && (
        <div className={`p-3 rounded-lg text-sm ${feedback.type === "success" ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-red-50 text-red-700 border border-red-200"}`}>
          {feedback.msg}
        </div>
      )}

      {job.archivedAt && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3">
          <div className="text-sm text-red-800">
            <b>Cancelled and archived</b> {new Date(job.archivedAt).toLocaleDateString("en-US")}{job.archivedBy ? ` by ${job.archivedBy}` : ""}{job.archivedReason ? `: ${job.archivedReason}` : ""}. It is off the working lists and still in Previous Jobs.
          </div>
          <Button size="sm" variant="outline" onClick={handleRestore}>Restore ticket</Button>
        </div>
      )}

      {/* ================================================================= */}
      {/* 1. HEADER                                                         */}
      {/* ================================================================= */}
      <div className="flex flex-wrap items-start gap-4">
        <Link href="/dashboard/jobs">
          <Button variant="ghost" size="icon" className="mt-1"><ArrowLeft className="h-5 w-5" /></Button>
        </Link>
        <div className="flex-1 min-w-[18rem]">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-bold text-gray-900 truncate">{job.name}</h1>
            <Badge className={getStatusColor(job.status)}>{(job as any).fmHistory ? "DEL" : getStatusLabel(job.status)}</Badge>
            <Badge className={getPriorityColor(job.priority)}>{job.priority}</Badge>
            {job.productType && (
              <Badge className={job.productType === "FOLDING_CARTON" ? "bg-emerald-100 text-emerald-700" : "bg-sky-100 text-sky-700"}>
                {job.productType === "FOLDING_CARTON" ? "Folding Carton" : "Commercial Print"}
              </Badge>
            )}
            <Badge className={jobTypeColor}>{jobTypeLabel}</Badge>
            {job.isLate && <Badge className="bg-red-100 text-red-700">LATE</Badge>}
            {job.isBlocked && <Badge className="bg-orange-100 text-orange-700">BLOCKED</Badge>}
          </div>
          <p className="text-sm text-gray-500 mt-1">
            <span className="font-mono font-medium text-gray-700">{job.jobNumber}</span>
            {" "}&middot;{" "}
            <span className="font-medium text-gray-700">{job.companyName}</span>
            {" "}&middot; Order{" "}
            <Link href={`/dashboard/orders/${job.orderId}`} className="text-green-700 hover:underline font-medium">{job.orderNumber}</Link>
          </p>
        </div>
        {/* Wraps under the title on narrower screens so every button stays on screen (Carrie 12/4/26). */}
        <div className="flex flex-wrap gap-2">
          {!confirmDelete ? (
            <>
              <Button variant="outline" onClick={() => { setEditing(!editing); if (!editing) setEditForm({ name: job.name, description: job.description || "", quantity: String(job.quantity), dueDate: job.dueDate, priority: job.priority }); }} className="gap-1.5">
                {editing ? <><X className="h-4 w-4" />Cancel</> : <><Pencil className="h-4 w-4" />Edit</>}
              </Button>
              <a href={`/dashboard/jobs/${jobId}/print`} target="_blank">
                <Button variant="outline" className="gap-1.5">
                  <Printer className="h-4 w-4" />Print Ticket
                </Button>
              </a>
              <a href={`/dashboard/jobs/${jobId}/print?copies=3`} target="_blank" title="Two for Darrin (one for paper ordering), one for entering the job">
                <Button variant="outline" className="gap-1.5">
                  <Printer className="h-4 w-4" />Print 3 copies
                </Button>
              </a>
              <a href={`/print/proof-form/${jobId}`} target="_blank">
                <Button variant="outline" className="gap-1.5">
                  <FileCheck className="h-4 w-4" />Proof Form
                </Button>
              </a>
              {/dermazone/i.test(job.companyName) && <a href={`/print/dermazone-qa/${jobId}`} target="_blank">
                <Button variant="outline" className="gap-1.5">
                  <FileCheck className="h-4 w-4" />Dermazone QA
                </Button>
              </a>}
              {/* Change order (Mary 5/18) — reopen the source quote as a new
                  revision; converting it re-syncs this job in place. */}
              <Button
                variant="outline"
                className="gap-1.5 text-brand-600 border-brand-200 hover:bg-brand-50"
                disabled={coBusy}
                onClick={async () => {
                  if (!job || coBusy) return;
                  setCoBusy(true);
                  try {
                    const res = await fetch("/api/quotes", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ changeOrderForJobId: job.id }),
                    });
                    const data = await res.json();
                    if (!res.ok || !data.quote?.id) {
                      alert(data.error || "Couldn't start a change order for this job. It may not have an originating quote.");
                      setCoBusy(false);
                      return;
                    }
                    router.push(`/dashboard/quotes/estimate?draftId=${data.quote.id}`);
                  } catch {
                    alert("Couldn't start a change order — please try again.");
                    setCoBusy(false);
                  }
                }}
              >
                {coBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileCheck className="h-4 w-4" />}
                Change Order
              </Button>
<Button
                variant="outline"
                className="gap-1.5 text-emerald-600 border-emerald-200 hover:bg-emerald-50"
                onClick={async () => {
                  if (!job) return;
                  // Check for existing invoices on this job
                  let existingInvoices: any[] = [];
                  try {
                    const invRes = await fetch("/api/payments");
                    const invData = await invRes.json();
                    existingInvoices = (invData.invoices || []).filter((inv: any) => inv.jobId === job.id);
                  } catch {}

                  const quotedPrice = (job as any).quotedPrice || (job as any).estimatedCost || ((job as any).unitPrice ? (job as any).unitPrice * job.quantity : 0);
                  const totalInvoiced = existingInvoices.reduce((s: number, inv: any) => s + inv.total, 0);
                  const totalPaid = existingInvoices.reduce((s: number, inv: any) => {
                    let paid = 0;
                    if (inv.depositPaid) paid += inv.depositAmount;
                    if (inv.balancePaid) paid += (inv.total - inv.depositAmount);
                    return s + paid;
                  }, 0);
                  const outstanding = quotedPrice - totalPaid;

                  let amount = quotedPrice;
                  let message = `Quoted Price: $${quotedPrice.toLocaleString()}`;
                  if (existingInvoices.length > 0) {
                    message += `\nAlready Invoiced: $${totalInvoiced.toLocaleString()}`;
                    message += `\nPaid So Far: $${totalPaid.toLocaleString()}`;
                    message += `\nStill Owed: $${outstanding.toLocaleString()}`;
                    amount = outstanding > 0 ? outstanding : quotedPrice;
                  }

                  const input = prompt(`${message}\n\nEnter invoice amount ($):`, String(amount > 0 ? amount : ""));
                  if (!input) return;
                  amount = parseFloat(input);
                  if (isNaN(amount) || amount <= 0) { alert("Invalid amount"); return; }

                  try {
                    const res = await fetch("/api/payments", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "create_invoice",
                        customerName: job.companyName || "",
                        companyId: job.companyId || null,
                        description: `${job.jobNumber} - ${job.name}`,
                        subtotal: amount,
                        jobId: job.id,
                        orderId: job.orderId,
                      }),
                    });
                    const data = await res.json();
                    if (res.ok) {
                      alert(`Invoice ${data.invoice.invoiceNumber} created!\nTotal (with tax): $${data.invoice.total.toLocaleString()}`);
                    } else {
                      alert(data.error || "Failed to create invoice");
                    }
                  } catch { alert("Failed to create invoice"); }
                }}
              >
                <DollarSign className="h-4 w-4" />Create Invoice
              </Button>
              <Button
                variant="outline"
                className="gap-1.5"
                onClick={() => setReorderOpen(true)}
              >
                <Copy className="h-4 w-4" />Duplicate / Reorder
              </Button>
              {!job.archivedAt && <Button variant="outline" className="gap-1.5 text-red-600 border-red-200 hover:bg-red-50" onClick={() => { setArchiveReason(""); setConfirmDelete(true); }}>
                <Archive className="h-4 w-4" />Cancel &amp; archive
              </Button>}
              <Button
                onClick={handleAdvance}
                disabled={advancing || currentStageIndex >= STAGES.length - 1}
                className={`gap-1.5 ${job.status === "CUSTOMER_APPROVAL" ? "bg-emerald-600 hover:bg-emerald-700 text-white" : ""}`}
              >
                {advancing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ChevronRight className="h-4 w-4" />}
                {job.status === "CUSTOMER_APPROVAL" ? "▶ Release to Production" : "Advance Stage"}
              </Button>
            </>
          ) : (
            <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded-lg px-4 py-2">
              <span className="text-sm text-red-700">Cancel this ticket? It is archived, not deleted.</span>
              <input aria-label="Why it is cancelled" autoFocus value={archiveReason} onChange={(e) => setArchiveReason(e.target.value)} placeholder="Why? e.g. customer cancelled" className="h-8 w-56 rounded-md border border-red-200 bg-white px-2 text-sm" />
              <Button size="sm" className="bg-red-600 hover:bg-red-700" onClick={handleDelete} disabled={deleting || !archiveReason.trim()}>
                {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Cancel & archive"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>Keep it</Button>
            </div>
          )}
        </div>
      </div>

      {/* Darrin's Status + Press up top (11/20/26: the old phase banner, stage steps and
          sub-status confused everyone, so they sit behind "Show production stages"). */}
      {(job as any).fmHistory ? (
        // 2026 FileMaker history (Benjy 12/2/26): the job was run in FileMaker, so the working panels don't apply.
        <Card className="border-gray-300 bg-gray-50 p-4">
          <p className="text-sm font-semibold text-gray-900">DEL</p>
          <p className="mt-1 text-sm text-gray-700">This job is delivered{(job as any).fmEntered ? ` (entered ${new Date((job as any).fmEntered).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })})` : ""}.{(job as any).quotedPrice ? ` Sell price $${Number((job as any).quotedPrice).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.` : " No sell price on file."} To run it again, make a copy of it as a new job.</p>
          {/* Carrie 12/4/26: duplicate straight from a job found in Previous Jobs. */}
          <Button className="mt-3 gap-1.5" onClick={() => setReorderOpen(true)}><Copy className="h-4 w-4" />Duplicate / Reorder</Button>
        </Card>
      ) : (
      <WipBar jobId={job.id} onShowStages={() => setShowStages((v) => !v)} stagesOpen={showStages} />
      )}
      {reorderOpen && <ReorderDialog source={{ id: job.id, jobNumber: job.jobNumber, name: job.name, companyName: job.companyName, quantity: job.quantity }} onClose={() => setReorderOpen(false)} />}

      {/* Payment terms + press gate (Benjy 11/17) */}
      {!(job as any).fmHistory && <JobPaymentPanel jobId={job.id} />}
      {!(job as any).fmHistory && <SendToProduction jobId={job.id} />}

      {/* Darrin's routing review (11/18/26) */}
      {!(job as any).fmHistory && <RoutingPanel jobId={job.id} />}
      <JobCocs jobId={job.id} />

      {/* Edit Form */}
      {editing && (
        <Card className="p-4 border-brand-200 bg-brand-50/30">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div><label className="block text-xs font-medium text-gray-600 mb-1">Job Name</label><Input value={editForm.name} onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))} /></div>
            <div><label className="block text-xs font-medium text-gray-600 mb-1">Quantity</label><Input type="number" value={editForm.quantity} onChange={(e) => setEditForm((p) => ({ ...p, quantity: e.target.value }))} /></div>
            <div><label className="block text-xs font-medium text-gray-600 mb-1">Due Date</label><Input type="date" value={editForm.dueDate} onChange={(e) => setEditForm((p) => ({ ...p, dueDate: e.target.value }))} /></div>
            <div><label className="block text-xs font-medium text-gray-600 mb-1">Priority</label><Select value={editForm.priority} onChange={(e) => setEditForm((p) => ({ ...p, priority: e.target.value }))} options={[{ value: "LOW", label: "Low" }, { value: "NORMAL", label: "Normal" }, { value: "HIGH", label: "High" }, { value: "URGENT", label: "Urgent" }]} /></div>
          </div>
          <div className="flex justify-end mt-3">
            <Button onClick={handleSaveEdit} disabled={saving} className="gap-1.5">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Save Changes
            </Button>
          </div>
        </Card>
      )}

      {showStages && (<>
      {/* ================================================================= */}
      {/* 2. STAGE PROGRESS STEPPER                                         */}
      {/* ================================================================= */}
      {/* ─── Stage Progress: 5 high-level phases as primary view, with     */}
      {/* the granular 19-stage detail collapsed behind a toggle. The phase */}
      {/* order matches getStageGroup. Active phase + completed phases are  */}
      {/* color-coded; click a phase to jump to its first stage.            */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>Production stages</CardTitle>
            <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-gray-600 whitespace-nowrap">Sub-status:</label>
                <select
                  value={job.subStatus || ""}
                  onChange={(e) => updateJobField("subStatus", e.target.value)}
                  className="rounded-md border border-gray-300 bg-white px-2 py-1 text-xs focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                >
                  <option value="">— pick one —</option>
                  <option value="In Progress">In Progress</option>
                  <option value="Working">Working</option>
                  <option value="Out on Proof">Out on Proof</option>
                  <option value="Awaiting Customer">Awaiting Customer</option>
                  <option value="Ready to Plate">Ready to Plate</option>
                  <option value="Plates Done">Plates Done</option>
                  <option value="Ready to Print">Ready to Print</option>
                  <option value="Waiting on Artwork">Waiting on Artwork</option>
                  <option value="Waiting on Paper">Waiting on Paper</option>
                  <option value="On Hold">On Hold</option>
                  <option value="Done">Done</option>
                </select>
              </div>

            <button
              type="button"
              onClick={() => setShowStageDetail((v) => !v)}
              className="text-xs text-brand-600 hover:underline"
            >
              {showStageDetail ? "Hide detailed stages" : "Show detailed stages"}
            </button>
          </div>
        </CardHeader>
        <CardContent>
          {/* Primary: 5 phases */}
          {(() => {
            const PHASES: { key: string; label: string; firstStage: string; stages: string[] }[] = [
              { key: "PRE_PRESS",   label: "Pre-Press",   firstStage: "ARTWORK_RECEIVED", stages: ["ARTWORK_RECEIVED","STRUCTURAL_DESIGN","PROOFING","CUSTOMER_APPROVAL","PREPRESS","PLATING"] },
              { key: "READY",       label: "Ready",       firstStage: "MATERIALS_ORDERED",stages: ["MATERIALS_ORDERED","MATERIALS_RECEIVED","SCHEDULED"] },
              { key: "PRODUCTION",  label: "Production",  firstStage: "PRINTING",         stages: ["PRINTING","COATING_FINISHING","DIE_CUTTING","GLUING_FOLDING","QA"] },
              { key: "FULFILLMENT", label: "Fulfillment", firstStage: "PACKED",           stages: ["PACKED","SHIPPED","DELIVERED","INVOICED"] },
            ];
            const currentPhase = getStageGroupMeta(job.status).group;
            const currentPhaseIdx = PHASES.findIndex(p => p.key === currentPhase);
            return (
              <div className="flex items-center gap-0">
                {PHASES.map((phase, i) => {
                  const isCompleted = i < currentPhaseIdx;
                  const isCurrent = i === currentPhaseIdx;
                  // Stage progress within current phase
                  const stageInPhaseIdx = phase.stages.indexOf(job.status);
                  const stagesInPhase = phase.stages.length;
                  return (
                    <div key={phase.key} className="flex items-center flex-1">
                      <button
                        type="button"
                        onClick={async () => {
                          if (job.status === phase.firstStage) return;
                          try { await fetch(`/api/jobs/${jobId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "setStatus", status: phase.firstStage }) }); } catch {}
                          setJob({ ...job, status: phase.firstStage });
                          flash(`Jumped to ${phase.label}`);
                        }}
                        className={`flex-1 px-3 py-2 rounded-lg border-2 transition-colors text-left ${
                          isCompleted ? "bg-green-50 border-green-400 hover:bg-green-100" :
                          isCurrent ? "bg-green-100 border-green-600 ring-2 ring-green-200" :
                          "bg-gray-50 border-gray-200 hover:bg-gray-100"
                        }`}
                        title={`Jump to ${phase.label}`}
                      >
                        <div className="flex items-center gap-2">
                          {isCompleted ? (
                            <CheckCircle className="h-4 w-4 text-green-600 shrink-0" />
                          ) : (
                            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${
                              isCurrent ? "bg-green-600 text-white" : "bg-gray-300 text-gray-600"
                            }`}>{i + 1}</span>
                          )}
                          <span className={`text-xs font-semibold ${
                            isCurrent ? "text-green-800" : isCompleted ? "text-green-700" : "text-gray-600"
                          }`}>{phase.label}</span>
                        </div>
                        {isCurrent && (
                          <p className="text-[10px] text-gray-600 mt-1">
                            {getStatusLabel(job.status)}
                            {stagesInPhase > 1 && ` · ${stageInPhaseIdx + 1}/${stagesInPhase}`}
                          </p>
                        )}
                      </button>
                      {i < PHASES.length - 1 && (
                        <div className={`h-0.5 w-3 ${isCompleted ? "bg-green-500" : "bg-gray-200"}`} />
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {/* Optional: granular 19-stage detail */}
          {showStageDetail && (
            <div className="mt-4 pt-4 border-t border-gray-200">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs text-gray-500">Detailed stages — click any to jump</p>
              </div>
              <div className="overflow-x-auto">
                <div className="flex items-center gap-0 min-w-[900px]">
                  {STAGES.map((stage, i) => {
                    const isCompleted = i < STAGES.indexOf(job.status);
                    const isCurrent = i === STAGES.indexOf(job.status);
                    return (
                      <div key={stage} className="flex items-center flex-1">
                        <div className="flex flex-col items-center flex-1">
                          <button
                            onClick={async () => {
                              if (stage === job.status) return;
                              try { await fetch(`/api/jobs/${jobId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "setStatus", status: stage }) }); } catch {}
                              setJob({ ...job, status: stage });
                              flash(`Jumped to ${getStatusLabel(stage)}`);
                            }}
                            className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-medium cursor-pointer transition-transform hover:scale-125 ${isCompleted ? "bg-green-600 text-white" : isCurrent ? "bg-green-600 text-white ring-4 ring-green-100" : "bg-gray-200 text-gray-500 hover:bg-gray-300"}`}
                            title={`Jump to: ${getStatusLabel(stage)}`}
                          >
                            {isCompleted ? <CheckCircle className="h-4 w-4" /> : <span>{i + 1}</span>}
                          </button>
                          <span className={`text-[10px] mt-1 text-center leading-tight ${isCurrent ? "font-semibold text-green-700" : isCompleted ? "text-green-600" : "text-gray-400"}`}>
                            {getStatusLabel(stage)}
                          </span>
                        </div>
                        {i < STAGES.length - 1 && (
                          <div className={`h-0.5 w-full ${i < STAGES.indexOf(job.status) ? "bg-green-500" : "bg-gray-200"}`} />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      </>)}

      {/* ================================================================= */}
      {/* 2c. GENERAL NOTES — cross-department critical info                */}
      {/* Added per Carrie's feedback: CSRs need one prominent notes field  */}
      {/* visible to every department (prepress, press, bindery, shipping) */}
      {/* instead of cramming critical info into margins and corners.       */}
      {/* ================================================================= */}
      <Card className="border-amber-300 bg-amber-50/50 print:border-2 print:border-black">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-amber-900">
            <CircleAlert className="h-4 w-4" />General Notes
            <span className="text-xs font-normal text-amber-700">— visible to all departments on the ticket &amp; printout</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <RichTextBox value={job.generalNotes || ""} label="General notes" rows={3} placeholder="Critical info everyone on this job needs to see: deadlines, mask pin #s, customer quirks, quality warnings, cross-department coordination... Select words and right-click to change size, style or color." className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500" onSave={(v) => updateJobField("generalNotes", v)} />
        </CardContent>
      </Card>

      {/* ================================================================= */}
      {/* 3. JOB TICKET INFO — Customer / Job split per Mike Metroka 5/1   */}
      {/* ================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* ── Customer Info pane (collapsible, default closed) ── */}
        <CollapsibleCard
          title="Customer Info"
          icon={<Users className="h-4 w-4" />}
          defaultOpen={false}
          summary={job.companyName}
        >
          <div className="grid grid-cols-2 gap-4">
            <div>
              <SectionLabel>Customer</SectionLabel>
              <p className="text-sm font-medium text-gray-900">{job.companyName}</p>
            </div>
            <div>
              <SectionLabel>Contact Name</SectionLabel>
              <Input
                defaultValue={job.contactName || ""}
                placeholder="Contact name..."
                onBlur={(e) => updateJobField("contactName", e.target.value)}
              />
            </div>
            <div>
              <SectionLabel>Customer PO</SectionLabel>
              <Input
                defaultValue={job.customerPO || ""}
                placeholder="PO #..."
                onBlur={(e) => updateJobField("customerPO", e.target.value)}
              />
            </div>
            <div>
              <SectionLabel>Estimate #</SectionLabel>
              <Input
                defaultValue={job.estimateNumber || ""}
                placeholder="Estimate #..."
                onBlur={(e) => { const v = e.target.value; Promise.resolve(updateJobField("estimateNumber", v)).then(() => setTimeout(() => window.dispatchEvent(new Event("gz-estimate")), 600)); }}
              />
              <EstimateLinkNote jobId={job.id} />
            </div>
            <div>
              <SectionLabel>Rep Name</SectionLabel>
              <Input
                defaultValue={job.repName || ""}
                placeholder="Rep name..."
                onBlur={(e) => updateJobField("repName", e.target.value)}
              />
            </div>
          </div>
        </CollapsibleCard>

        {/* ── Job Info pane (collapsible, default open — primary working area) ── */}
        <CollapsibleCard
          title="Job Info"
          icon={<Info className="h-4 w-4" />}
          defaultOpen={true}
          summary={`${formatNumber(job.quantity)} qty${job.finishedWidth && job.finishedHeight ? ` · ${job.finishedWidth}×${job.finishedHeight}` : ""}`}
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <SectionLabel>Quantity</SectionLabel>
                {/* Typed right here (Carrie 12/8/26: change the qty on a reorder). */}
                <Input
                  key={`qty-${job.quantity}`}
                  aria-label="Quantity"
                  inputMode="numeric"
                  defaultValue={job.quantity ? String(job.quantity) : ""}
                  className="max-w-[160px]"
                  onBlur={(e) => {
                    const n = parseInt(e.target.value.replace(/[,\s]/g, ""), 10);
                    if (!Number.isFinite(n) || n <= 0) { e.target.value = job.quantity ? String(job.quantity) : ""; return; }
                    if (n !== job.quantity) updateJobField("quantity", n);
                  }}
                />
              </div>
              {(job as any).quotedPrice > 0 && (
                <div>
                  <SectionLabel>Quoted Price</SectionLabel>
                  <p className="text-lg font-bold text-brand-600">${((job as any).quotedPrice).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
                </div>
              )}
            </div>

            <div>
              <SectionLabel>Job #</SectionLabel>
              {/* Correct it to FileMaker's # while both systems run (Carrie 12/2). */}
              <Input
                key={`jn-${job.jobNumber}`}
                aria-label="Job number"
                defaultValue={job.jobNumber}
                className="mb-3 max-w-[200px] font-mono"
                onBlur={async (e) => {
                  const v = e.target.value.trim().toUpperCase();
                  if (!v || v === job.jobNumber) { e.target.value = job.jobNumber; return; }
                  const r = await fetch(`/api/jobs/${jobId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobNumber: v }) });
                  const d = await r.json().catch(() => ({}));
                  if (r.ok) { setJob((prev) => (prev ? { ...prev, jobNumber: v } : prev)); flash(`Job # changed to ${v}`); }
                  else { e.target.value = job.jobNumber; flash(d.error || "Couldn't change the job #", "error"); }
                }}
              />
              <SectionLabel>Job Title</SectionLabel>
              {/* Typed right here, like FileMaker (Carrie 12/2). */}
              <Input
                key={`name-${job.name}`}
                aria-label="Job title"
                defaultValue={job.name}
                onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== job.name) updateJobField("name", v); }}
              />
            </div>

            {/* Page info line — # Pages / Self Cover / Plus Cover */}
            <div className="grid grid-cols-1 md:grid-cols-5 gap-4 items-end">
              <div>
                <SectionLabel># Pages</SectionLabel>
                <Input
                  type="number"
                  defaultValue={job.numPages || ""}
                  placeholder="0"
                  onBlur={(e) => updateJobField("numPages", parseInt(e.target.value) || 0)}
                />
              </div>
              <div className="flex items-center gap-4 pb-2 md:col-span-2">
                <Checkbox label="Self Cover" checked={job.softCover || false} onChange={(v) => updateJobField("softCover", v)} />
                <Checkbox label="Plus Cover" checked={job.plusCover || false} onChange={(v) => updateJobField("plusCover", v)} />
              </div>
              <div className="md:col-span-2">
                <SectionLabel>Job Type</SectionLabel>
                <Select
                  value={job.jobType || "NEW_ORDER"}
                  onChange={(e) => updateJobField("jobType", e.target.value)}
                  options={JOB_TYPE_OPTIONS}
                />
              </div>
            </div>

            {/* Press Check on its own line (Carrie 12/3/26): next to the cover boxes it was squeezed under Job Type and could not be seen. Prints checked on the ticket. */}
            <div className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2">
              <Checkbox label="Press Check" checked={job.pressCheck || false} onChange={(v) => updateJobField("pressCheck", v)} />
            </div>

            <div>
              <SectionLabel>Job Description</SectionLabel>
              {/* Several lines allowed: FileMaker descriptions like "EA OF 2 NAMES / names" (Carrie 12/8/26). */}
              <textarea
                key={`desc-${job.description || ""}`}
                aria-label="Job description"
                rows={Math.min(6, Math.max(2, (job.description || "").split("\n").length))}
                defaultValue={job.description || ""}
                placeholder="Name of the piece, e.g. Poster"
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                onBlur={(e) => { const v = e.target.value.trim(); if (v !== (job.description || "")) updateJobField("description", v || null); }}
              />
            </div>
            {/* Mary's estimate text from intake (Carrie 12/1): reference only, not printed. */}
            {job.estimateSpecs && (
              <details className="text-sm">
                <summary className="cursor-pointer text-xs font-medium text-gray-500">From the estimate (reference, not printed on the ticket)</summary>
                <p className="mt-1 whitespace-pre-wrap rounded-lg bg-gray-50 p-3 text-gray-700">{job.estimateSpecs}</p>
              </details>
            )}

            {/* Flat Size + Finished Size + Inks — moved here per Mike Metroka 5/1/26 */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-gray-100">
              <div>
                <SectionLabel>Flat Size (W x H)</SectionLabel>
                <div className="flex gap-2 items-center">
                  <Input type="number" defaultValue={job.flatSizeWidth || ""} placeholder="W" className="flex-1"
                    onBlur={(e) => updateJobField("flatSizeWidth", parseFloat(e.target.value) || 0)} />
                  <span className="text-gray-400 text-sm">x</span>
                  <Input type="number" defaultValue={job.flatSizeHeight || ""} placeholder="H" className="flex-1"
                    onBlur={(e) => updateJobField("flatSizeHeight", parseFloat(e.target.value) || 0)} />
                </div>
              </div>
              <div>
                <SectionLabel>Finished Size (W x H)</SectionLabel>
                <div className="flex gap-2 items-center">
                  <Input type="number" defaultValue={job.finishedWidth || ""} placeholder="W" className="flex-1"
                    onBlur={(e) => updateJobField("finishedWidth", parseFloat(e.target.value) || 0)} />
                  <span className="text-gray-400 text-sm">x</span>
                  <Input type="number" defaultValue={job.finishedHeight || ""} placeholder="H" className="flex-1"
                    onBlur={(e) => updateJobField("finishedHeight", parseFloat(e.target.value) || 0)} />
                </div>
              </div>
              <div>
                <SectionLabel>Ink Front</SectionLabel>
                <textarea defaultValue={job.inkFront || ""} placeholder='e.g. 4/0 CMYK' rows={3} aria-label="Ink front" className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                  onBlur={(e) => updateJobField("inkFront", e.target.value)} />
              </div>
              <div>
                <SectionLabel>Ink Back</SectionLabel>
                <textarea defaultValue={job.inkBack || ""} placeholder='e.g. 1/0 Black' rows={3} aria-label="Ink back" className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                  onBlur={(e) => updateJobField("inkBack", e.target.value)} />
              </div>
            </div>

            {/* Multi-row Job Line Items (versions/quantities) */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <SectionLabel>Versions / Line Items</SectionLabel>
                <Button variant="outline" size="sm" onClick={async () => {
                  const desc = prompt("Description (e.g. MR-30200 #7346 / 9,750):");
                  if (!desc) return;
                  const qty = prompt("Quantity:");
                  const flatSize = prompt("Flat size (e.g. 11x17):") || "";
                  const finSize = prompt("Finished size (e.g. 8.5x11):") || "";
                  let finishedWidth: number | null = null, finishedHeight: number | null = null;
                  if (finSize) {
                    const [w, h] = finSize.split(/[xX]/).map(s => parseFloat(s.trim()));
                    if (!isNaN(w)) finishedWidth = w;
                    if (!isNaN(h)) finishedHeight = h;
                  }
                  const inkSpec = prompt("Ink spec (e.g. 4/0 CMYK, or 5/4 +PMS):") || "";
                  const res = await fetch(`/api/jobs/${jobId}/lines`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "lineItem", description: desc, quantity: parseInt(qty || "1") || 1, flatSize, finishedWidth, finishedHeight, inkSpec }) });
                  if (res.ok) {
                    setFeedback({ msg: "Line item added", type: "success" }); setTimeout(() => setFeedback(null), 2000);
                    const lr = await fetch(`/api/jobs/${jobId}/lines`);
                    const ld = await lr.json();
                    if (ld.lineItems) setJob((prev: any) => prev ? { ...prev, lineItems: ld.lineItems } : prev);
                  }
                }}>+ Add Row</Button>
              </div>
              {/* One block per version, two rows of boxes, so it fits this half-width card (Carrie 12/8/26). */}
              <div className="space-y-2">
                    {((job as any).lineItems && (job as any).lineItems.length > 0) ? (
                      (job as any).lineItems.map((li: any, i: number) => {
                        // Boxes typed in place, saved when you leave the box (Carrie 12/8/26: the old
                        // click-a-cell pop-ups could not be found).
                        const saveLine = async (field: string, value: unknown) => {
                          const res = await fetch(`/api/jobs/${jobId}/lines`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "lineItem", itemId: li.id, field, value }) });
                          if (!res.ok) { flash("Couldn't save that change. Try again.", "error"); return; }
                          const d = await res.json().catch(() => ({}));
                          if (d.item) setJob((prev: any) => prev ? { ...prev, lineItems: prev.lineItems.map((x: any) => x.id === li.id ? { ...x, ...d.item } : x) } : prev);
                          flash("Saved");
                        };
                        const cellCls = "w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500";
                        const lab = (t: string, box: React.ReactNode) => (
                          <label className="block min-w-0"><span className="mb-0.5 block text-[11px] font-medium text-gray-500">{t}</span>{box}</label>
                        );
                        const text = (field: string, label: string, cur: any, extra = "") => (
                          <input key={`${li.id}-${field}-${cur ?? ""}`} aria-label={`${label}, version ${i + 1}`} defaultValue={cur ?? ""} className={`${cellCls} ${extra}`}
                            onBlur={(e) => { const v = e.target.value.trim(); if (v !== String(cur ?? "")) saveLine(field, v); }} />
                        );
                        const finSize = li.finishedWidth ? `${li.finishedWidth}${li.finishedHeight ? ` x ${li.finishedHeight}` : ""}` : "";
                        return (
                          <div key={li.id || i} className="rounded-lg border border-gray-200 bg-gray-50 p-2.5">
                            <div className="mb-1.5 flex items-center justify-between">
                              <span className="text-xs font-semibold text-gray-700">Version {String.fromCharCode(65 + (i % 26))}</span>
                              <button type="button" className="text-xs text-red-600 hover:underline" onClick={async () => {
                                if (!confirm(`Delete version ${String.fromCharCode(65 + (i % 26))}${li.description ? ` (${li.description})` : ""}?`)) return;
                                await fetch(`/api/jobs/${jobId}/lines`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "lineItem", itemId: li.id }) });
                                const lr = await fetch(`/api/jobs/${jobId}/lines`);
                                const ld = await lr.json();
                                if (ld.lineItems) setJob((prev: any) => prev ? { ...prev, lineItems: ld.lineItems } : prev);
                              }}>Delete</button>
                            </div>
                            <div className="grid grid-cols-[6rem_1fr] gap-2">
                              {lab("Qty", (
                                <input key={`${li.id}-qty-${li.quantity ?? ""}`} aria-label={`Quantity, version ${i + 1}`} inputMode="numeric" defaultValue={li.quantity ?? ""} className={`${cellCls} font-medium`}
                                  onBlur={(e) => {
                                    const n = parseInt(e.target.value.replace(/[,\s]/g, ""), 10);
                                    if (!Number.isFinite(n) || n < 0) { e.target.value = li.quantity ?? ""; return; }
                                    if (n !== li.quantity) saveLine("quantity", n);
                                  }} />
                              ))}
                              {lab("Description", text("description", "Description", li.description))}
                            </div>
                            <div className="mt-2 grid grid-cols-[1fr_1fr_1.5fr] gap-2">
                              {lab("Flat size", text("flatSize", "Flat size", li.flatSize))}
                              {lab("Finished size", (
                                <input key={`${li.id}-fin-${finSize}`} aria-label={`Finished size, version ${i + 1}`} defaultValue={finSize} placeholder="8.5 x 11" className={cellCls}
                                  onBlur={async (e) => {
                                    if (e.target.value.trim() === finSize) return;
                                    const [w, h] = e.target.value.split(/[xX]/).map((s) => parseFloat(s.trim()));
                                    await saveLine("finishedWidth", isNaN(w) ? null : w);
                                    await saveLine("finishedHeight", isNaN(h) ? null : h);
                                  }} />
                              ))}
                              {lab("Ink", text("inkSpec", "Ink spec", li.inkSpec))}
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <p className="rounded-lg border border-dashed border-gray-300 px-3 py-2 text-xs text-gray-500">No separate versions. The quantity, description and ink above are what print. Use + Add Row for a job with versions (names, kinds).</p>
                    )}
              </div>
              <p className="text-xs text-gray-400 mt-1">Type in any box; it saves when you click out of it.</p>
            </div>
          </div>
        </CollapsibleCard>

        {/* Right: Dates & Assignment — collapsible (default closed) per Mike */}
        <CollapsibleCard
          title="Dates & Assignment"
          icon={<Calendar className="h-4 w-4" />}
          defaultOpen={false}
          summary={`Due ${job.dueDate ? formatDate(job.dueDate) : "not set"}${job.proofDate ? ` · Proof ${formatDate(job.proofDate)}` : ""}`}
        >
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <SectionLabel>CSR</SectionLabel>
                <Select
                  value={job.csrName || ""}
                  onChange={(e) => updateJobField("csrName", e.target.value)}
                  options={[{ value: "", label: "Unassigned" }, ...employees.filter(u => ["CSR", "ADMIN", "OWNER", "GM"].includes(u.role)).map(u => ({ value: u.name, label: u.name }))]}
                />
              </div>
              <div>
                <SectionLabel>Sales Rep</SectionLabel>
                <Select
                  value={job.salesRepName || ""}
                  onChange={(e) => updateJobField("salesRepName", e.target.value)}
                  options={[{ value: "", label: "Unassigned" }, ...employees.filter(u => ["SALES_REP", "SALES_MANAGER", "OWNER", "GM"].includes(u.role)).map(u => ({ value: u.name, label: u.name }))]}
                />
              </div>
              <div>
                <SectionLabel>Production Owner</SectionLabel>
                <Select
                  value={job.productionOwnerName || ""}
                  onChange={(e) => updateJobField("productionOwnerName", e.target.value)}
                  options={[{ value: "", label: "Unassigned" }, ...employees.filter(u => ["PRODUCTION_MANAGER", "SENIOR_PLANT_MANAGER", "ADMIN", "OWNER", "GM"].includes(u.role)).map(u => ({ value: u.name, label: u.name }))]}
                />
              </div>
              <div>
                <SectionLabel>Due Date</SectionLabel>
                <p className="text-sm font-medium text-gray-900 py-2">{job.dueDate ? formatDate(job.dueDate) : "Not set"}</p>
              </div>
              <div>
                <SectionLabel>Proof Date</SectionLabel>
                <Input
                  type="date"
                  defaultValue={job.proofDate || ""}
                  onBlur={(e) => updateJobField("proofDate", e.target.value)}
                />
              </div>
              <div>
                <SectionLabel>Entered Date</SectionLabel>
                <p className="text-sm font-medium text-gray-900 py-2">{job.enteredDate ? formatDate(job.enteredDate) : "Not set"}</p>
              </div>
            </div>

          </div>
        </CollapsibleCard>
      </div>

      {/* The rest of the FileMaker ticket (Darrin's sample, 11/20/26) */}
      <TicketDetails jobId={jobId} />

      {/* ================================================================= */}
      {/* 4. STOCK & SPECS                                                  */}
      {/* ================================================================= */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Layers className="h-4 w-4" />Stock &amp; Specs</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2">
              <SectionLabel>Stock Description</SectionLabel>
              <Select
                value={stockPicked?.id ?? (job.stockDescription ? "typed" : "")}
                onChange={(e) => pickStock(e.target.value)}
                options={[{ value: "", label: "Select stock..." }, ...(!stockPicked && job.stockDescription ? [{ value: "typed", label: `${job.stockDescription}${stockNamed.length > 1 ? " (pick the size)" : ""}` }] : []), ...dbMaterials.map(m => {
                  const avail = m.onHand ?? 0;
                  const short = m.isShort || avail <= 0;
                  const tag = short ? " ⚠ SHORT" : m.isLow ? " ⚠ LOW" : avail > 0 ? ` — ${avail.toLocaleString()} on hand` : "";
                  return { value: m.id, label: `${m.name}${m.size ? `, ${m.size}` : ""}${m.sku ? ` (${m.sku})` : ""}${tag}` };
                })]}
              />
              {/* Inventory status strip for selected stock */}
              {!stockPicked && stockNamed.length > 1 && (
                <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">Inventory has this paper as {stockNamed.length} items: {stockNamed.map((m) => `${m.size || "no size"} (${m.sku || "no item #"})`).join(", ")}. Pick the right one above to check the count.</p>
              )}
              {job.stockDescription && (() => {
                const sel = stockPicked;
                if (!sel) return null;
                const onHand = sel.onHand ?? 0;
                const allocated = sel.allocated ?? 0;
                const available = sel.available ?? 0;
                const unit = sel.unit || "sheets";
                // Sheets, not pieces (Darrin 12/14/26): 1,500 pieces 4-up on a 2-out parent sheet is
                // 200 parent sheets. Use the sheet count typed in the first Stock row; with none, don't guess.
                const rows: any[] = Array.isArray((job as any).stockLines) ? (job as any).stockLines : [];
                const sheetRow = rows.find((r) => /\d/.test(String(r?.qty || "")));
                const needed = sheetRow ? parseInt(String(sheetRow.qty).replace(/[^\d]/g, ""), 10) || 0 : 0;
                const shortForJob = needed > 0 && onHand < needed;
                const bg = shortForJob || sel.isShort ? "bg-red-50 border-red-200 text-red-800"
                          : sel.isLow ? "bg-amber-50 border-amber-200 text-amber-800"
                          : "bg-emerald-50 border-emerald-200 text-emerald-800";
                return (
                  <div className={`mt-2 rounded-lg border px-3 py-2 text-xs ${bg}`}>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span><span className="font-semibold">Available:</span> {available.toLocaleString()}</span>
                      <span><span className="font-semibold">Allocated:</span> {allocated.toLocaleString()}</span>
                      <span><span className="font-semibold">On Hand:</span> {onHand.toLocaleString()} {unit}</span>
                      {needed > 0 ? <span><span className="font-semibold">Needed for this job:</span> {needed.toLocaleString()} {unit} (from the Stock row)</span>
                        : <span className="text-gray-500">Type the sheet count in the Stock row above to check it against inventory.</span>}
                    </div>
                    {shortForJob && (
                      <div className="mt-1 font-medium">
                        ⚠ Not enough on hand — switch Paper Source to "Order New" and flag for purchasing.
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
            <div className="flex items-end">
              <Checkbox
                label="FSC Certified"
                checked={job.fscCertified || false}
                onChange={(v) => updateJobField("fscCertified", v)}
              />
            </div>

            {/* Paper Source — Darrin flags whether to use on-hand stock or order fresh */}
            <div className="lg:col-span-3">
              <SectionLabel>Paper Source</SectionLabel>
              <div className="flex flex-wrap items-center gap-2">
                {([
                  { value: "on_hand", label: "Use On Hand", color: "emerald" },
                  { value: "order_new", label: "Order New", color: "amber" },
                  { value: "customer_supplied", label: "Customer Supplied", color: "blue" },
                ] as const).map(opt => {
                  const active = (job.paperSource || "on_hand") === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => updateJobField("paperSource", opt.value)}
                      className={`px-4 py-2 rounded-lg border text-sm font-medium transition-colors ${
                        active
                          ? opt.color === "emerald" ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                          : opt.color === "amber" ? "border-amber-500 bg-amber-50 text-amber-700"
                          : "border-blue-500 bg-blue-50 text-blue-700"
                          : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
                {job.paperSource === "order_new" && job.stockDescription && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await fetch("/api/purchases", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            jobId: job.id,
                            category: "paper",
                            description: `${job.stockDescription}${stockPicked?.size ? `, ${stockPicked.size}` : ""} — Job ${job.jobNumber} (${job.quantity?.toLocaleString() || "?"} units)`,
                            status: "needed",
                          }),
                        });
                        if (res.ok) { window.dispatchEvent(new Event("gz-purchases")); alert("Added to Outside services & purchase orders on this job. Make the PO from there."); }
                        else alert("Could not flag for purchase. Check the inventory / purchasing page.");
                      } catch { alert("Network error flagging purchase."); }
                    }}
                    className="ml-2 px-3 py-2 rounded-lg bg-amber-600 text-white text-sm font-medium hover:bg-amber-700"
                  >
                    + Flag for Purchasing
                  </button>
                )}
              </div>
              <p className="text-xs text-gray-500 mt-2">
                {job.paperSource === "order_new" && "Darrin: flag this if on-hand inventory is spoken for. Click Flag for Purchasing to send to the purchase queue."}
                {job.paperSource === "on_hand" && "Using existing inventory. Make sure the stock isn't allocated to another job."}
                {job.paperSource === "customer_supplied" && "Customer is providing the paper — no purchase needed."}
              </p>
            </div>

            <div>
              <SectionLabel>Blanket No.</SectionLabel>
              <Input
                defaultValue={job.blanketNumber || ""}
                placeholder="Blanket #..."
                onBlur={(e) => updateJobField("blanketNumber", e.target.value)}
              />
            </div>
            <div>
              <SectionLabel>Die #</SectionLabel>
              <textarea
                defaultValue={job.dieNumber || ""}
                placeholder="Die # and any die notes..."
                rows={3} aria-label="Die number and notes"
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                onBlur={(e) => updateJobField("dieNumber", e.target.value)}
              />
            </div>

            {/* Flat Size + Finished Size + Inks moved to Job Info pane (Mike Metroka 5/1/26) */}

            <div>
              <SectionLabel>Varnish / Coating</SectionLabel>
              <textarea
                defaultValue={job.varnish || ""}
                placeholder="e.g. Aqueous Gloss"
                rows={3} aria-label="Varnish or coating"
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                onBlur={(e) => updateJobField("varnish", e.target.value)}
              />
            </div>
          </div>

          <div className="flex gap-6 mt-4 pt-4 border-t border-gray-100">
            <Checkbox label="Has Bleeds" checked={job.hasBleeds || false} onChange={(v) => updateJobField("hasBleeds", v)} />
            {/* Self Cover / Plus Cover moved to page-info row at top of ticket per CSR feedback */}
          </div>
        </CardContent>
      </Card>

      {/* Pre-press (12/4/26 demo): no separate stage. The CSR ticks Proof approved in */}
      {/* "Ready for production?" at the top; these notes are for Mike.               */}
      <div>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileCheck className="h-4 w-4" />Pre-Press Instructions
            </CardTitle>
          </CardHeader>
          <CardContent>
            <RichTextBox value={job.prepressNotes || ""} label="Pre-press instructions" rows={3} placeholder="Notes for Mike: proof rounds, structural design, plate requirements, trapping... Select words and right-click to change size, style or color." className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500" onSave={(v) => updateJobField("prepressNotes", v)} />
          </CardContent>
        </Card>
      </div>

      {/* Always in view, in its own box (Mike and Carrie 12/10/26). */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><FileCheck className="h-4 w-4" />Preflight Report</CardTitle>
        </CardHeader>
        <CardContent>
          <RichTextBox value={job.preflightReport || ""} label="Preflight report" rows={3} placeholder="Preflight findings, color builds and anything to remember next time..." className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500" onSave={(v) => updateJobField("preflightReport", v)} />
        </CardContent>
      </Card>

      {/* Outside services & purchase orders: one card (demo feedback 12/4/26) */}
      <JobPurchaseOrders jobId={job.id} />

      {/* ================================================================= */}
      {/* 5. PRESS INFORMATION                                              */}
      {/* ================================================================= */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Printer className="h-4 w-4" />Press Information</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <SectionLabel>Press Assignment</SectionLabel>
              <Select
                value={job.pressAssignment || ""}
                onChange={(e) => updateJobField("pressAssignment", e.target.value)}
                options={pressOptions(job.pressAssignment)}
              />
            </div>
            <div className="flex items-end pb-2">
              <Checkbox label="LED Ink" checked={job.ledInk || false} onChange={(v) => updateJobField("ledInk", v)} />
            </div>
            <div>
              <SectionLabel>Format / Info</SectionLabel>
              <Input
                defaultValue={job.pressFormat || ""}
                placeholder="Format info..."
                onBlur={(e) => updateJobField("pressFormat", e.target.value)}
              />
            </div>
            <div>
              <SectionLabel>Imposition</SectionLabel>
              <Input
                defaultValue={job.imposition || ""}
                placeholder="Imposition..."
                onBlur={(e) => updateJobField("imposition", e.target.value)}
              />
            </div>
            <div>
              <SectionLabel># Up</SectionLabel>
              <Input
                defaultValue={upShown(job)}
                placeholder="Number, or pages like 1-4"
                maxLength={40}
                onBlur={(e) => { const v = e.target.value.trim(); if (v !== upShown(job)) updateJobField("upText", v); }}
              />
            </div>
            <div>
              <SectionLabel>Running Size</SectionLabel>
              <Input
                defaultValue={job.runningSize || ""}
                placeholder='e.g. 28" x 40"'
                onBlur={(e) => updateJobField("runningSize", e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-4 pt-4 border-t border-gray-100">
            <div>
              <SectionLabel>Make Ready Count</SectionLabel>
              <Input
                type="number"
                defaultValue={job.makeReadyCount || ""}
                placeholder="0"
                onBlur={(e) => updateJobField("makeReadyCount", parseInt(e.target.value) || 0)}
              />
            </div>
            <div>
              <SectionLabel>First Pass Count</SectionLabel>
              <Input
                type="number"
                defaultValue={job.firstPassCount || ""}
                placeholder="0"
                onBlur={(e) => updateJobField("firstPassCount", parseInt(e.target.value) || 0)}
              />
            </div>
            <div>
              <SectionLabel>Finish Count</SectionLabel>{/* Carrie 12/2: prints under Finish Count on the ticket */}
              <Input
                type="number"
                defaultValue={job.finalPressCount || ""}
                placeholder="0"
                onBlur={(e) => updateJobField("finalPressCount", parseInt(e.target.value) || 0)}
              />
            </div>
            <div>
              <SectionLabel>Pressman Initials</SectionLabel>
              <Input
                defaultValue={job.pressmanInitials || ""}
                placeholder="Initials..."
                className="uppercase"
                onBlur={(e) => updateJobField("pressmanInitials", e.target.value.toUpperCase())}
              />
            </div>
          </div>

          {/* Multi-row Press Runs */}
          <div className="mt-4 pt-4 border-t border-gray-100">
            <div className="flex items-center justify-between mb-2">
              <SectionLabel>Press Runs</SectionLabel>
              <Button variant="outline" size="sm" onClick={async () => {
                // Pre-fill each prompt from the job-level press fields so Kelsey
                // doesn't have to re-type what she already picked in the dropdowns.
                const press = prompt("Press (e.g. KOM, Offset #2):", job.pressAssignment || "");
                const form = prompt("Form # / Info:", job.pressFormat || "");
                const finish = prompt("Finish Count:", job.finalPressCount ? String(job.finalPressCount) : "");
                const makeReady = prompt("Make Ready:", job.makeReadyCount ? String(job.makeReadyCount) : "");
                const runSize = prompt("Running Size (e.g. 23X29):", job.runningSize || "");
                const imp = prompt("Imposition (e.g. 1-Side):", job.imposition || "");
                const nUp = prompt("# Up (a number, or pages like 1-4):", upShown(job));
                const ink = prompt("Ink (e.g. 5/0):", job.inkFront || "");
                if (press) {
                  const res = await fetch(`/api/jobs/${jobId}/lines`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "pressRun", press, formNumber: form, finishCount: finish, makeReady, runningSize: runSize, imposition: imp, upText: nUp, inkSpec: ink }) });
                  if (res.ok) {
                    setFeedback({ msg: "Press run added", type: "success" }); setTimeout(() => setFeedback(null), 2000);
                    const lr = await fetch(`/api/jobs/${jobId}/lines`);
                    const ld = await lr.json();
                    if (ld.pressRuns) setJob((prev: any) => prev ? { ...prev, pressRuns: ld.pressRuns } : prev);
                  }
                }
              }}>+ Add Press Run</Button>
            </div>
            <div className="bg-gray-50 rounded-lg overflow-hidden border overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="bg-gray-100"><th className="p-2 text-left font-medium">Press</th><th className="p-2 text-left font-medium">Form#</th><th className="p-2 text-right font-medium">Finish Ct</th><th className="p-2 text-right font-medium">Make Ready</th><th className="p-2 text-left font-medium">Size</th><th className="p-2 text-left font-medium">Imposition</th><th className="p-2 text-right font-medium">#Up</th><th className="p-2 text-left font-medium">Ink</th></tr></thead>
                <tbody>
                  {((job as any).pressRuns && (job as any).pressRuns.length > 0) ? (
                    (job as any).pressRuns.map((pr: any, i: number) => (
                      <tr key={pr.id || i} className="border-t"><td className="p-2">{pr.press || "—"}</td><td className="p-2">{pr.formNumber || "—"}</td><td className="p-2 text-right">{pr.finishCount?.toLocaleString() || "—"}</td><td className="p-2 text-right">{pr.makeReady?.toLocaleString() || "—"}</td><td className="p-2">{pr.runningSize || "—"}</td><td className="p-2">{pr.imposition || "—"}</td><td className="p-2 text-right">{upShown(pr) || "—"}</td><td className="p-2">{pr.inkSpec || "—"}</td></tr>
                    ))
                  ) : (
                    <tr className="border-t"><td className="p-2">{job.pressAssignment || "—"}</td><td className="p-2">{job.pressFormat || "—"}</td><td className="p-2 text-right">{job.finalPressCount || "—"}</td><td className="p-2 text-right">{job.makeReadyCount || "—"}</td><td className="p-2">{job.runningSize || "—"}</td><td className="p-2">{job.imposition || "—"}</td><td className="p-2 text-right">{upShown(job) || "—"}</td><td className="p-2">{job.inkFront || "—"}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-gray-400 mt-1">Click &quot;+ Add Press Run&quot; for additional press entries (multiple forms/passes)</p>
          </div>

          <div className="mt-4 pt-4 border-t border-gray-100">
            <SectionLabel>Press Notes</SectionLabel>
            <RichTextBox value={job.pressNotes || ""} label="Press notes" rows={3} placeholder="Press notes, special instructions... Select words and right-click to change size, style or color." className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500" onSave={(v) => updateJobField("pressNotes", v)} />
          </div>
        </CardContent>
      </Card>

      {/* ================================================================= */}
      {/* 6. BINDERY INSTRUCTIONS                                           */}
      {/* ================================================================= */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Scissors className="h-4 w-4" />Bindery Instructions</CardTitle>
        </CardHeader>
        <CardContent>
          <BinderyLines jobId={jobId} />
          <div className="mt-4 pt-4 border-t border-gray-100">
            <SectionLabel>Bindery Instructions</SectionLabel>
            <RichTextBox value={job.binderyNotes || ""} label="Bindery instructions" rows={3} placeholder="Special bindery instructions... Select words and right-click to change size, style or color." className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" onSave={(v) => updateJobField("binderyNotes", v)} />
          </div>
        </CardContent>
      </Card>

      {/* ================================================================= */}
      {/* 6a¹. FILES — artwork/dielines/specs collected anywhere upstream.    */}
      {/* Passing every id the job knows (job, quote request, company) means  */}
      {/* a file a rep attached back when this was still a lead is already    */}
      {/* here for pre-press — nobody has to re-send it (Benjy 8/5).          */}
      {/* ================================================================= */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Paperclip className="h-4 w-4" />Files</CardTitle>
          <p className="text-xs text-gray-600">Artwork, dielines and specs for this account — including anything attached before the job existed.</p>
        </CardHeader>
        <CardContent>
          <AttachmentPanel compact scope={{ jobId: job.id, quoteRequestId: quoteRequest?.id || undefined, companyId: job.companyId || undefined }} />
        </CardContent>
      </Card>

      {/* ================================================================= */}
      {/* 6a². FROM QUOTE REQUEST — long-tail fields that don't have Job cols */}
      {/* ================================================================= */}
      {quoteRequest && (
        <Card className="border-blue-200 bg-blue-50/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-blue-900">
              <FileCheck className="h-4 w-4" />From Quote Request #{quoteRequest.requestNumber}
            </CardTitle>
            <p className="text-xs text-gray-600">Read-only snapshot of the original CSR intake — source of truth for fields the ticket doesn't track directly.</p>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-3">
              {(() => {
                const qr = quoteRequest;
                const rows: Array<[string, any]> = [];
                const push = (label: string, v: any) => { if (v != null && v !== "" && v !== false) rows.push([label, v === true ? "Yes" : String(v)]); };
                push("Job type", qr.jobType && qr.jobType !== "new" ? (qr.jobType === "exact_reprint" ? "EXACT REPRINT" : "REPRINT W/ CHANGES") : null);
                push("Pickup from", qr.pickupJobNumber);
                push("Low-res proofs", qr.lowResProofs);
                push("Hi-res proofs", qr.hiResProofs);
                push("Orientation", qr.orientation);
                push("Colors S1", qr.colorsSide1);
                push("Colors S2", qr.colorsSide2);
                push("Coating S1", qr.coatingSide1);
                push("Coating S2", qr.coatingSide2);
                push("Flood UV", qr.floodUv && (qr.uvSides || "yes"));
                push("Spot UV", qr.spotUv && (qr.uvSides || "yes"));
                push("Flood LED UV", qr.floodLedUv && (qr.ledUvSides || "yes"));
                push("Spot LED UV", qr.spotLedUv && (qr.ledUvSides || "yes"));
                push("Aqueous", qr.aqueous);
                push("Dry trap", qr.drytrap);
                push("Fold type", qr.foldType);
                push("Saddle stitch", qr.saddleStitch);
                push("Corner stitch", qr.cornerStitch);
                push("Perfect bind", qr.perfectBind);
                push("Plastic coil", qr.plasticCoil);
                push("Wire-O", qr.wireO);
                push("GBC", qr.gbc);
                push("Case bind", qr.caseBind);
                push("Lamination", qr.lamination);
                push("Foil", qr.foil && `${qr.foil}${qr.foilIsNew ? " (NEW)" : ""}`);
                push("Emboss", qr.emboss && `${qr.emboss}${qr.embossIsNew ? " (NEW)" : ""}`);
                push("Die cut", qr.dieCut && `${qr.existingDieNumber ? `#${qr.existingDieNumber}` : "yes"}${qr.dieVHSize ? ` (${qr.dieVHSize})` : ""}`);
                push("Drill", qr.drill);
                push("Punch", qr.punch);
                push("Score", qr.score);
                push("Perf", qr.perf);
                push("Round corner", qr.roundCorner);
                push("Numbering", qr.numbering);
                push("NCR pad", qr.ncrPad);
                push("Band", qr.bandIn);
                push("Wrap", qr.wrapIn);
                push("Pad", qr.padIn);
                push("Mailing", qr.mailingServices);
                push("Wafer seal", qr.waferSeal && `${qr.waferSealTabs ? `x${qr.waferSealTabs}` : ""}${qr.waferSealLocation ? ` @ ${qr.waferSealLocation}` : ""}`);
                push("# Pockets", qr.numPockets);
                push("Artwork", qr.artworkIsNew ? "NEW" : qr.artworkFileName || qr.artworkUrl || null);
                push("Vendor", qr.vendorName);
                return rows.map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-2 border-b border-blue-100 py-1">
                    <span className="text-gray-600">{k}</span>
                    <span className="font-medium text-gray-900">{v}</span>
                  </div>
                ));
              })()}
            </div>
            {quoteRequest.specialInstructions && (
              <div className="mt-3 rounded border border-blue-200 bg-white p-2 text-xs">
                <div className="font-semibold text-blue-900">Special instructions</div>
                <div className="whitespace-pre-wrap text-gray-700">{quoteRequest.specialInstructions}</div>
              </div>
            )}
            {quoteRequest.customColorCoatingNotes && (
              <div className="mt-2 rounded border border-blue-200 bg-white p-2 text-xs">
                <div className="font-semibold text-blue-900">Color / coating notes</div>
                <div className="whitespace-pre-wrap text-gray-700">{quoteRequest.customColorCoatingNotes}</div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Pre-Press section moved above Outside Purchases — see Section 4a. */}

      {/* ================================================================= */}
      {/* 6c. PAYMENT INFO / TERMS                                           */}
      {/* ================================================================= */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><DollarSign className="h-4 w-4" />Payment Info</CardTitle>
        </CardHeader>
        <CardContent>
          <SectionLabel>Invoicing Instructions <span className="font-normal normal-case text-gray-400">(prints on the ticket, like FileMaker)</span></SectionLabel>
          <RichTextBox value={job.invoiceInstructions || ""} label="Invoicing instructions" rows={3} placeholder={"e.g. ADDRESS INVOICE TO: ...\nE-MAIL INVOICE TO: ...\nSelect words and right-click to change size, style or color."} className="mb-3 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500" onSave={(v) => updateJobField("invoiceInstructions", v)} />
          <SectionLabel>Payment notes <span className="font-normal normal-case text-gray-400">(not printed)</span></SectionLabel>
          <textarea
            defaultValue={job.paymentNotes || ""}
            placeholder="Payment terms, deposit received, PO reference, billing instructions..."
            rows={3}
            className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            onBlur={(e) => updateJobField("paymentNotes", e.target.value)}
          />
        </CardContent>
      </Card>

      {/* ================================================================= */}
      {/* 8. DELIVERY & SAMPLES                                             */}
      {/* ================================================================= */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Truck className="h-4 w-4" />Delivery &amp; Samples</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <SectionLabel>Delivery QTY</SectionLabel>
              <Input
                type="number"
                defaultValue={job.deliveryQty || ""}
                placeholder="0"
                onBlur={(e) => updateJobField("deliveryQty", parseInt(e.target.value) || 0)}
              />
            </div>
            <div>
              <SectionLabel>Packaging</SectionLabel>
              <Input
                defaultValue={job.packaging || ""}
                placeholder="e.g. Shrink wrap on skids"
                onBlur={(e) => updateJobField("packaging", e.target.value)}
              />
            </div>
            <div>
              <SectionLabel>Delivery To</SectionLabel>
              <textarea
                defaultValue={job.deliveryTo || ""}
                rows={4}
                placeholder="One line each: company, attn, street, city ST zip"
                onBlur={(e) => updateJobField("deliveryTo", e.target.value)}
                className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-6 mt-4 pt-4 border-t border-gray-100 items-end">
            <Checkbox
              label="Samples Required"
              checked={job.samplesRequired || false}
              onChange={(v) => updateJobField("samplesRequired", v)}
            />
            <div className="flex-1 min-w-[200px]">
              <SectionLabel>Samples To</SectionLabel>
              <Input
                defaultValue={job.samplesTo || ""}
                placeholder="Where to send samples..."
                onBlur={(e) => updateJobField("samplesTo", e.target.value)}
              />
            </div>
            <Checkbox
              label="Samples Checked"
              checked={job.samplesChecked || false}
              onChange={(v) => updateJobField("samplesChecked", v)}
            />
          </div>
        </CardContent>
      </Card>

      {/* ================================================================= */}
      {/* 9. ADDITIONAL INFO                                                */}
      {/* ================================================================= */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Info className="h-4 w-4" />Additional Info</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <SectionLabel>AA Charges</SectionLabel>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">$</span>
                <Input
                  type="number"
                  defaultValue={job.aaCharges || ""}
                  placeholder="0.00"
                  className="pl-7"
                  onBlur={(e) => updateJobField("aaCharges", parseFloat(e.target.value) || 0)}
                />
              </div>
            </div>
            <div>
              <SectionLabel>Vendor Information</SectionLabel>
              <RichTextBox value={job.vendorInfo || ""} label="Vendor information" rows={6} placeholder="Vendor notes, contact info... Select words and right-click to change size, style or color." className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500" onSave={(v) => updateJobField("vendorInfo", v)} />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ================================================================= */}
      {/* SHIPMENT / COMMENTS                                              */}
      {/* ================================================================= */}
      {/* Proofing and QA cards archived — team doesn't use them (Apr 2026) */}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Shipment */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Send className="h-4 w-4" />Shipment</CardTitle>
          </CardHeader>
          <CardContent>
            {(job.status === "PACKED" || job.status === "SHIPPED") ? (
              <div className="space-y-3">
                <Button size="sm" className="w-full" onClick={async () => {
                  const carrier = prompt("Carrier (e.g. FedEx, UPS):");
                  const tracking = prompt("Tracking number:");
                  if (carrier && tracking) {
                    await fetch("/api/shipments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId: job.orderId, carrier, trackingNumber: tracking }) }).catch(() => {});
                    flash(`Shipment created: ${carrier} ${tracking}`);
                  }
                }}>Create Shipment</Button>
              </div>
            ) : (
              <p className="text-sm text-gray-400 text-center py-4">Available when job is packed.</p>
            )}
          </CardContent>
        </Card>

        {/* 13. Comments */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><MessageSquare className="h-4 w-4" />Comments</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <Input placeholder="Add a comment..." onKeyDown={async (e) => {
                if (e.key === "Enter" && (e.target as HTMLInputElement).value) {
                  const val = (e.target as HTMLInputElement).value;
                  flash(`Comment added: "${val}"`);
                  (e.target as HTMLInputElement).value = "";
                }
              }} />
              <p className="text-xs text-gray-400">Press Enter to post</p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

// Proofs card — tied to job, visible to customer via portal
// COCs printed for this job (Shayla 11/19): the copy kept on the job.
function JobCocs({ jobId }: { jobId: string }) {
  const [list, setList] = useState<any[]>([]);
  useEffect(() => { fetch(`/api/coc?jobId=${jobId}`).then((r) => r.json()).then((d) => setList(d.cocs || [])).catch(() => {}); }, [jobId]);
  if (!list.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm">
      <span className="font-medium text-gray-700">Certificates of Conformance</span>
      {list.map((c) => <a key={c.id} href={`/print/coc/${c.id}`} target="_blank" rel="noreferrer" className="rounded bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800 hover:underline">COC #{c.label} · {new Date(c.createdAt).toLocaleDateString("en-US")}</a>)}
    </div>
  );
}

// Under the ticket's Estimate #: what it is linked to (Denise 12/4/26). Estimate numbers
// and job numbers stay separate; this is the link accounting bills from.
function EstimateLinkNote({ jobId }: { jobId: string }) {
  const [b, setB] = useState<any>(null);
  useEffect(() => {
    const load = () => fetch(`/api/jobs/${jobId}/billing`).then((r) => r.json()).then((d) => setB(d.error ? null : d)).catch(() => {});
    load();
    window.addEventListener("gz-estimate", load);
    return () => window.removeEventListener("gz-estimate", load);
  }, [jobId]);
  const e = b?.estimate;
  if (!b) return null;
  if (!e) return <p className="mt-1 text-[11px] text-gray-400">{b.job.estimateNumber ? "Not an estimate number (no link)." : "No estimate linked. Fine for samples and reorders."}</p>;
  const usd = (n: number) => `$${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return (
    <p className="mt-1 text-[11px] text-emerald-700">
      Linked to {e.source === "em" ? "E&M" : "Godzilla"} estimate {e.source === "godzilla" ? <Link href={`/dashboard/quotes/${e.id}`} className="underline">{e.number}</Link> : e.number}
      {e.quantity ? ` · ${Number(e.quantity).toLocaleString()}` : ""}{e.totalPrice ? ` · ${usd(e.totalPrice)}` : ""}. Accounting bills from it.
    </p>
  );
}
