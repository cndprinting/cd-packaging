import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { readCartonQuote } from "@/lib/carton-quote-reader";

// Reads an E&M estimate PDF for the carton shipping estimate (Nitay 12/29/26).
// POST { base64, mediaType } -> { read }. Nothing is saved. The math runs on the page.
export const maxDuration = 120;
const CAN_USE = new Set(["OWNER", "GM", "ADMIN", "PRODUCTION_MANAGER", "SENIOR_PLANT_MANAGER", "ACCOUNTING", "ESTIMATOR", "CSR", "SALES_REP", "SALES_MANAGER"]);

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session || !CAN_USE.has(session.role)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const mediaType = String(b.mediaType || "");
  if (!b.base64 || !(mediaType === "application/pdf" || /^image\/(png|jpeg|gif|webp)$/.test(mediaType))) return NextResponse.json({ error: "Attach the quote as a PDF or a picture." }, { status: 400 });
  if (String(b.base64).length > 5_500_000) return NextResponse.json({ error: "That file is too big. Try a PDF under 4 MB." }, { status: 400 });
  const read = await readCartonQuote({ base64: String(b.base64), mediaType });
  if (!read) return NextResponse.json({ error: "Could not read that quote. Type the sizes, paper and quantities in below." }, { status: 422 });
  return NextResponse.json({ read });
}
