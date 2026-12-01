import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { flexOptions, priceFlexJob, defaultFlexSpec } from "@/lib/flex-staff-quote";
import { FLEX_CAN_USE } from "@/lib/flex-assist";

// FlexPack price on Nitay's engine (Benjy 11/30/26). GET = option lists, POST = price a spec.
// Costs never leave the server except to the staff roles allowed on FlexPack.
export async function GET() {
  const session = await getSession();
  if (!session || !FLEX_CAN_USE.has(session.role)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ options: flexOptions(), defaultSpec: defaultFlexSpec() });
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session || !FLEX_CAN_USE.has(session.role)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  return NextResponse.json({ result: priceFlexJob(body.spec, { mode: "margin", pct: Number(body.pricing?.pct) || 40 }) });
}
