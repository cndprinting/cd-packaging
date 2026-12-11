import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { canCredit } from "@/lib/credit-app";
import { open } from "@/lib/credit-app-crypto";

// Download a file a customer attached to their credit application (owners and accounting only).
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session || !canCredit(session.role)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const prisma: any = (await import("@/lib/prisma")).default;
  const id = req.nextUrl.searchParams.get("id") || "";
  const f = id ? await prisma.creditAppFile.findUnique({ where: { id } }) : null;
  if (!f) return NextResponse.json({ error: "Not found" }, { status: 404 });
  let bytes: Buffer;
  try { bytes = open(f.data); } catch { return NextResponse.json({ error: "Could not unlock the file (encryption key problem)" }, { status: 500 }); }
  const safe = String(f.name).replace(/[^\w. -]/g, "_");
  return new NextResponse(new Uint8Array(bytes), { headers: {
    "Content-Type": f.contentType,
    "Content-Disposition": `${req.nextUrl.searchParams.get("dl") === "1" ? "attachment" : "inline"}; filename="${safe}"`,
    "Cache-Control": "private, no-store",
  } });
}
