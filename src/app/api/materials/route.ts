import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { staffSession, denied } from "@/lib/api-guard";
import { canPerformAction, type AppRole } from "@/lib/permissions";
import { reorderFor, sheets, stockFields, stockItem } from "@/lib/paper-stock";

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function GET() {
  if (!(await staffSession())) return denied(); // 11/22/26 lock-down: staff login required
  try {
    const prisma = (await import("@/lib/prisma")).default;
    if (!prisma) return NextResponse.json({ materials: [], source: "empty" });
    const materials = await prisma.material.findMany({ include: { lots: true }, orderBy: { name: "asc" } });
    return NextResponse.json({ materials: materials.map(stockItem), source: "database" });
  } catch (error) {
    console.error("Materials GET error:", error);
    return NextResponse.json({ error: "Failed to fetch materials" }, { status: 500 });
  }
}

// Add an item. Until 12/16/26 this dropped the quantity, weight, coating, size and price (Darrin's INV-597).
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session || !canPerformAction(session.role as AppRole, "inventory:edit")) return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  try {
    const body = await request.json();
    const f = stockFields(body);
    if ("error" in f) return NextResponse.json({ error: f.error }, { status: 400 });
    const qty = sheets(body.available);
    if (Number.isNaN(qty)) return NextResponse.json({ error: "Available is a whole number of sheets, like 1,500." }, { status: 400 });
    const prisma: any = (await import("@/lib/prisma")).default;
    const material = await prisma.material.create({
      data: { ...f.data, reorderPoint: reorderFor(qty || 0), lots: { create: { quantityOnHand: qty || 0, cost: f.data.pricePerM } } },
      include: { lots: true },
    });
    return NextResponse.json({ material: stockItem(material) });
  } catch (error: any) {
    if (error?.code === "P2002") return NextResponse.json({ error: "That item number is already in inventory. Click it in the list to add sheets." }, { status: 409 });
    console.error("Material POST error:", error);
    return NextResponse.json({ error: "Failed to create material" }, { status: 500 });
  }
}
