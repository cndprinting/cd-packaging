import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { cdiOwner } from "@/lib/cdi";
import { applyPriceSheet, readPriceSheet } from "@/lib/cdi-sheet";

// Martin's price sheet (12/11/26). Benjy and Nitay only. Without apply=1 it only says what would change.
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session || !cdiOwner(session)) return NextResponse.json({ error: "Only Benjy or Nitay can load prices" }, { status: 403 });
  const prisma: any = (await import("@/lib/prisma")).default;
  if (!prisma) return NextResponse.json({ error: "Database not available" }, { status: 500 });
  try {
    const f = await req.formData();
    const file = f.get("file");
    if (!(file instanceof File) || !/\.xlsx$/i.test(file.name)) return NextResponse.json({ error: "Pick Martin's Excel file (.xlsx)" }, { status: 400 });
    if (file.size > 5_000_000) return NextResponse.json({ error: "That file is too big" }, { status: 400 });
    const items = await readPriceSheet(await file.arrayBuffer());
    const result = await applyPriceSheet(prisma, items, session.name, f.get("apply") === "1");
    return NextResponse.json({ ok: true, total: items.length, ...result });
  } catch (e: any) {
    console.error("CDI price sheet failed", e);
    return NextResponse.json({ error: e?.message || "Could not read that file" }, { status: 400 });
  }
}
