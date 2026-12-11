import { NextResponse } from "next/server";
import { cdiAccess } from "@/lib/cdi";
import { getSession } from "@/lib/session";

export async function GET() {
  try {
    const user = await getSession();

    if (!user) {
      return NextResponse.json({ user: null }, { status: 401 });
    }

    // Sales pipeline access is a per-user DB flag (not in the JWT) so it
    // takes effect without re-login (Benjy 6/26).
    let pipelineAccess = false;
    let ticketViewOnly = user.role === "SHIPPING";
    try {
      const prismaModule = await import("@/lib/prisma");
      const prisma = prismaModule.default;
      if (prisma) {
        const u = await prisma.user.findUnique({ where: { id: user.id }, select: { pipelineAccess: true, jobTicketEdit: true } });
        pipelineAccess = !!u?.pipelineAccess;
        // Shipping sees job tickets read-only unless allowed to edit (Shayla 12/7/26).
        ticketViewOnly = user.role === "SHIPPING" && !u?.jobTicketEdit;
      }
    } catch { /* default false */ }

    // Social media tab (Benjy 10/18): Albert, Nitay, Simon (Shimmie) and Benjy only.
    const socialAccess = user.role === "OWNER" || ["bwaxman@cndprinting.com", "nlaor@cndprinting.com", "awaxman@cndprinting.com", "sjacoby@cndprinting.com"].includes((user.email || "").toLowerCase());
    return NextResponse.json({ user: { ...user, pipelineAccess, socialAccess, ticketViewOnly, cdiAccess: cdiAccess(user) } });
  } catch (error) {
    console.error("Session error:", error);
    return NextResponse.json({ user: null }, { status: 500 });
  }
}
