import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { canPerformAction, type AppRole } from "@/lib/permissions";

/* eslint-disable @typescript-eslint/no-explicit-any */
// Undo a paper-out entry made in Godzilla: the sheets go back to On Hand. Imported sheet rows stay.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session || !canPerformAction(session.role as AppRole, "inventory:edit")) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  const { id } = await params;
  const prisma: any = (await import("@/lib/prisma")).default;
  try {
    const ok = await prisma.$transaction(async (tx: any) => {
      const r = await tx.paperUsage.findUnique({ where: { id } });
      if (!r?.materialId) return false;
      if ((await tx.paperUsage.deleteMany({ where: { id } })).count !== 1) return false;
      const lot = await tx.inventoryLot.findFirst({ where: { materialId: r.materialId }, orderBy: { createdAt: "asc" } });
      if (lot) await tx.inventoryLot.update({ where: { id: lot.id }, data: { quantityAllocated: { decrement: r.quantityOut } } });
      return true;
    });
    return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "That entry can't be undone." }, { status: 400 });
  } catch (error) {
    console.error("Paper usage DELETE error:", error);
    return NextResponse.json({ error: "Failed to undo" }, { status: 500 });
  }
}
