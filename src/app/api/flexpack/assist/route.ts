import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { runFlexAssist, FLEX_CAN_USE } from "@/lib/flex-assist";
import { readArtwork, artworkSummary } from "@/lib/artwork-read";

export const maxDuration = 120;

// FlexPack assistant (Nitay 11/30/26): plain-English job or an attached PDF/image -> filled-in, priced job.
// Small files come in the request body; bigger ones are uploaded to storage first and arrive as a URL.
const MAX_FILE = 30 * 1024 * 1024;

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session || !FLEX_CAN_USE.has(session.role)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const message = String(body.message || "").slice(0, 8000);

  let file: { name: string; mediaType: string; data: string; facts?: string } | null = null;
  if (body.file) {
    const name = String(body.file.name || "file").slice(0, 200);
    let buf: Buffer | null = null;
    if (typeof body.file.data === "string" && body.file.data) buf = Buffer.from(body.file.data, "base64");
    else if (typeof body.file.url === "string") {
      const url = body.file.url;
      if (!/^https:\/\/[a-z0-9.-]+\.public\.blob\.vercel-storage\.com\//i.test(url)) return NextResponse.json({ error: "Upload the file first" }, { status: 400 });
      const r = await fetch(url).catch(() => null);
      if (!r || !r.ok) return NextResponse.json({ error: "Could not read the uploaded file" }, { status: 400 });
      buf = Buffer.from(await r.arrayBuffer());
    }
    if (!buf || !buf.length) return NextResponse.json({ error: "The file was empty" }, { status: 400 });
    if (buf.length > MAX_FILE) return NextResponse.json({ error: "That file is over 30 MB. Send a smaller PDF (a spec sheet or a dieline page)." }, { status: 400 });
    const lower = name.toLowerCase();
    const mediaType = lower.endsWith(".pdf") ? "application/pdf" : lower.endsWith(".png") ? "image/png" : /\.jpe?g$/.test(lower) ? "image/jpeg" : lower.endsWith(".webp") ? "image/webp" : lower.endsWith(".gif") ? "image/gif" : "";
    if (!mediaType) return NextResponse.json({ error: "Attach a PDF or an image (PNG, JPG)." }, { status: 400 });
    let facts: string | undefined;
    try { facts = artworkSummary(await readArtwork(buf, name)); } catch { /* facts are a bonus */ }
    file = { name, mediaType, data: buf.toString("base64"), facts };
  }

  if (!message.trim() && !file) return NextResponse.json({ error: "Type the job or attach a file." }, { status: 400 });
  const out = await runFlexAssist({
    history: Array.isArray(body.history) ? body.history : [],
    message, spec: body.spec, pricing: { mode: "margin", pct: Number(body.pricing?.pct) || 40 }, file,
  });
  if (!out.ok) return NextResponse.json({ error: out.error, detail: out.detail }, { status: 502 });
  return NextResponse.json(out);
}
