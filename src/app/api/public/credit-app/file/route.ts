import { NextRequest, NextResponse } from "next/server";
import { FILE_KINDS, FILE_MAX, FILE_TYPES } from "@/lib/credit-app";
import { seal } from "@/lib/credit-app-crypto";
import { findOpenApp } from "@/lib/credit-app-server";

// Customer attaches a tax card, financial statement or tax return to their credit
// application. Stored encrypted in the database, one file per kind (a new one replaces the old).

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
async function db() { return (await import("@/lib/prisma")).default as any; }

export async function POST(req: NextRequest) {
  const prisma = await db();
  let fd: FormData;
  try { fd = await req.formData(); } catch { return bad("Could not read the file. It may be too big (4 MB limit)."); }
  const r = await findOpenApp(prisma, String(fd.get("t") || ""));
  if ("error" in r) return r.error;
  const kind = String(fd.get("kind") || "");
  if (!FILE_KINDS.some(([k]) => k === kind)) return bad("Unknown file type");
  const file = fd.get("file");
  if (!(file instanceof File) || !file.size) return bad("Pick a file first");
  if (file.size > FILE_MAX) return bad("That file is over 4 MB. Please send a smaller copy, or email it to Denise.");
  const type = file.type || "application/octet-stream";
  if (!FILE_TYPES.includes(type)) return bad("Please attach a PDF or a photo (JPG or PNG).");
  let data: string;
  try { data = seal(Buffer.from(await file.arrayBuffer())); } catch { return bad("We couldn't store the file securely. Please email it to Denise instead.", 500); }
  await prisma.creditAppFile.deleteMany({ where: { appId: r.app.id, kind } });
  const f = await prisma.creditAppFile.create({ data: { appId: r.app.id, kind, name: file.name.slice(0, 160), contentType: type, size: file.size, data }, select: { id: true, kind: true, name: true, size: true } });
  return NextResponse.json({ ok: true, file: f });
}

export async function DELETE(req: NextRequest) {
  const prisma = await db();
  const sp = req.nextUrl.searchParams;
  const r = await findOpenApp(prisma, sp.get("t") || "");
  if ("error" in r) return r.error;
  await prisma.creditAppFile.deleteMany({ where: { appId: r.app.id, id: sp.get("id") || "" } });
  return NextResponse.json({ ok: true });
}
