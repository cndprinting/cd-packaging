import { NextRequest, NextResponse } from "next/server";
import { repCompanyGuard } from "@/lib/rep-scope";
import { staffSession, denied } from "@/lib/api-guard";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await staffSession())) return denied(); // 11/22/26 lock-down: staff login required
  try {
    const { id } = await params; { const g = await repCompanyGuard(id); if (g) return g; } // sales reps: own accounts only (11/24/26)
    const prismaModule = await import("@/lib/prisma");
    const prisma = prismaModule.default;
    if (!prisma) return NextResponse.json({ error: "Database not available" }, { status: 500 });

    const company = await prisma.company.findUnique({
      where: { id },
      include: {
        contacts: { orderBy: { name: "asc" } },
        orders: {
          include: { jobs: true },
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!company) return NextResponse.json({ error: "Company not found" }, { status: 404 });

    // Get quotes for this company
    const quotes = await prisma.quote.findMany({
      where: { OR: [{ companyId: company.id }, { customerName: company.name }], source: { not: "em" } } as any, // by id too, so a renamed customer keeps its quotes
      orderBy: { createdAt: "desc" },
    });

    // Calculate summary stats
    const totalRevenue = company.orders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
    const totalJobs = company.orders.reduce((sum, o) => sum + o.jobs.length, 0);
    const activeJobs = company.orders.reduce((sum, o) => sum + o.jobs.filter(j => j.status !== "DELIVERED" && j.status !== "INVOICED").length, 0);
    // One flat list of this customer's jobs for the page (Benjy 12/2/26): open ones first, then history.
    const DONE = ["SHIPPED", "DELIVERED", "INVOICED"];
    const day = (d: Date | null | undefined) => (d ? d.toISOString().split("T")[0] : null);
    const jobs = company.orders.flatMap((o) => o.jobs.filter((j) => !j.isTest).map((j) => ({
      id: j.id, jobNumber: j.jobNumber, name: j.name, quantity: j.quantity, price: j.quotedPrice ?? null,
      entered: day(j.enteredDate || j.createdAt), due: day(j.dueDate), open: !DONE.includes(j.status),
      // Darrin's words: DEL once it is delivered, his WIP status while it is open, New before he routes it.
      status: DONE.includes(j.status) ? "DEL" : j.status === "PACKED" ? "COMP" : j.routeStatus || "New",
    }))).sort((a, b) => (b.entered || "").localeCompare(a.entered || ""));
    const lastOrder = jobs[0]?.entered || null;

    return NextResponse.json({
      company: {
        ...company,
        totalRevenue,
        totalJobs,
        activeJobs,
        totalOrders: company.orders.length,
        totalQuotes: quotes.length,
        orders: [], // the page uses the flat job list now; thousands of order rows are not sent
        jobs, lastOrder,
      },
      quotes: quotes.map(q => ({
        id: q.id,
        quoteNumber: q.quoteNumber,
        productName: q.productName,
        quantity: q.quantity,
        totalPrice: q.totalPrice,
        status: q.status.toLowerCase(),
        createdAt: q.createdAt.toISOString().split("T")[0],
      })),
    });
  } catch (error) {
    console.error("Company detail error:", error);
    return NextResponse.json({ error: "Failed to load company" }, { status: 500 });
  }
}
