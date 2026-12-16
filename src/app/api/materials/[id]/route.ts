import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { canPerformAction, type AppRole } from "@/lib/permissions";
import { reorderFor, sheets, stockFields, stockItem } from "@/lib/paper-stock";

/* eslint-disable @typescript-eslint/no-explicit-any */
// Edit an item. `addSheets` adds to Available; `available` corrects it. Allocated only moves with paper-out entries.
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session || !canPerformAction(session.role as AppRole, "inventory:edit")) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  const { id } = await params;
  try {
    const body = await request.json();
    const f = stockFields(body);
    if ("error" in f) return NextResponse.json({ error: f.error }, { status: 400 });
    const add = sheets(body.addSheets);
    const set = sheets(body.available);
    if (Number.isNaN(add) || Number.isNaN(set)) return NextResponse.json({ error: "Sheets are whole numbers, like 1,500." }, { status: 400 });
    const prisma: any = (await import("@/lib/prisma")).default;
    const result = await prisma.$transaction(async (tx: any) => {
      const m = await tx.material.findUnique({ where: { id }, include: { lots: { orderBy: { createdAt: "asc" } } } });
      if (!m) return { error: "Item not found", status: 404 };
      const now = stockItem(m);
      const available = (set ?? now.available) + (add || 0);
      if (available < now.allocated && available !== now.available) return { error: `${now.allocated.toLocaleString()} sheets are already used on jobs, so Available can't be less than that.`, status: 400 };
      const lot = m.lots[0] ?? (await tx.inventoryLot.create({ data: { materialId: id } }));
      await tx.inventoryLot.update({ where: { id: lot.id }, data: { quantityOnHand: { increment: available - now.available }, cost: f.data.pricePerM } });
      const saved = await tx.material.update({ where: { id }, data: { ...f.data, ...(available !== now.available ? { reorderPoint: reorderFor(available - now.allocated) } : {}) }, include: { lots: true } });
      return { material: stockItem(saved) };
    });
    if (result.error) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json(result);
  } catch (error: any) {
    if (error?.code === "P2002") return NextResponse.json({ error: "Another item already has that item number." }, { status: 409 });
    console.error("Material PATCH error:", error);
    return NextResponse.json({ error: "Failed to save" }, { status: 500 });
  }
}
