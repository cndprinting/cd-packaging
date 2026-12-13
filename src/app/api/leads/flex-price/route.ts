import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";

// Leads tab "Price it on FlexPack and email me" (Benjy 12/13/26). Same as the button on the
// sales review page, for any pouch/label/bag lead, old or new. The price goes to the person
// who clicked. Albert, Simon, Benjy and Nitay only.
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  const { claimerForEmail, priceForClaimer } = await import("@/lib/agent/sales-hold");
  const key = claimerForEmail(session.email);
  if (!key) return NextResponse.json({ error: "Only Albert, Simon, Benjy and Nitay can price flexible quotes this way." }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const id = String(body.id || "");
  const prisma = (await import("@/lib/prisma")).default;
  if (!prisma || !id) return NextResponse.json({ error: "Missing lead" }, { status: 400 });
  const lead = await prisma.lead.findUnique({ where: { id }, select: { productCategory: true, intakeRaw: true } });
  const { isFlexFamily } = await import("@/lib/agent/flex-review");
  if (!lead || !isFlexFamily(lead)) return NextResponse.json({ error: "This isn't a flexible packaging lead." }, { status: 400 });
  const problem = await priceForClaimer(prisma, id, key);
  if (problem) return NextResponse.json({ error: problem }, { status: 409 });
  return NextResponse.json({ ok: true, message: "The FlexPack price is on its way to your inbox, with a quote ready to send. Nothing went to the customer." });
}
