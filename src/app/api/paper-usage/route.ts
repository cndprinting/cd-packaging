import { NextRequest, NextResponse } from "next/server";
import { staffSession, denied } from "@/lib/api-guard";
import { getSession } from "@/lib/session";
import { canPerformAction, type AppRole } from "@/lib/permissions";
import { dayDate, itemNumber, sheets, stockItem } from "@/lib/paper-stock";

export async function GET(request: NextRequest) {
  if (!(await staffSession())) return denied(); // 11/22/26 lock-down: staff login required
  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search");
    const job = searchParams.get("job");

    const prismaModule = await import("@/lib/prisma");
    const prisma = prismaModule.default;
    if (!prisma) return NextResponse.json({ records: [], total: 0 });

    const where: any = {};
    if (job) where.jobNumber = { contains: job, mode: "insensitive" };
    if (search) {
      where.OR = [
        { jobNumber: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
        { itemNumber: { contains: search, mode: "insensitive" } },
      ];
    }

    const [records, total] = await Promise.all([
      prisma.paperUsage.findMany({ where, orderBy: [{ date: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }], take: 100 }),
      prisma.paperUsage.count({ where }),
    ]);

    return NextResponse.json({ records, total });
  } catch (error) {
    console.error("Paper usage GET error:", error);
    return NextResponse.json({ records: [], total: 0 });
  }
}

// Paper used from inventory on a job (Darrin's "INV Paper OUT" form). Saves the entry and moves Allocated.
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session || !canPerformAction(session.role as AppRole, "inventory:edit")) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  try {
    const body = await request.json();
    const jobNumber = String(body.jobNumber ?? "").trim();
    const qty = sheets(body.sheets);
    const date = dayDate(body.date);
    if (!body.materialId) return NextResponse.json({ error: "Pick the paper." }, { status: 400 });
    if (!jobNumber) return NextResponse.json({ error: "Type the job number." }, { status: 400 });
    if (!qty) return NextResponse.json({ error: "Type the number of sheets used, like 1,500." }, { status: 400 });
    if (!date) return NextResponse.json({ error: "Check the date." }, { status: 400 });
    const prisma: any = (await import("@/lib/prisma")).default;
    const result = await prisma.$transaction(async (tx: any) => {
      const m = await tx.material.findUnique({ where: { id: String(body.materialId) }, include: { lots: { orderBy: { createdAt: "asc" } } } });
      if (!m) return { error: "That paper is no longer in inventory.", status: 404 };
      const now = stockItem(m);
      const tooMany = { error: `Only ${Math.max(now.onHand, 0).toLocaleString()} on hand. If more came in, add it to the item first.`, status: 400 };
      if (qty > now.onHand) return tooMany;
      const lot = m.lots[0];
      // The quantityAllocated match stops two people using the same sheets at once.
      const moved = await tx.inventoryLot.updateMany({ where: { id: lot.id, quantityAllocated: lot.quantityAllocated }, data: { quantityAllocated: { increment: qty } } });
      if (moved.count !== 1) return { error: "Someone else just used this paper. Try again.", status: 409 };
      const record = await tx.paperUsage.create({ data: {
        materialId: m.id, enteredBy: session.name || session.email, itemNumber: itemNumber(m.sku) || null, jobNumber, date, source: "Inventory", direction: "OUT",
        quantityOut: qty, weight: m.weight, coating: m.coating, stockType: m.category, size: m.size, description: m.description || m.name,
        pricePerM: m.pricePerM, totalOut: m.pricePerM ? Math.round(qty * m.pricePerM / 10) / 100 : null,
      } });
      return { record };
    });
    if (result.error) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json(result);
  } catch (error) {
    console.error("Paper usage POST error:", error);
    return NextResponse.json({ error: "Failed to save" }, { status: 500 });
  }
}
