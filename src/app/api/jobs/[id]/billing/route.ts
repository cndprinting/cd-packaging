import { NextRequest, NextResponse } from "next/server";
import { staffSession, denied } from "@/lib/api-guard";
import { repCanJob, notYours } from "@/lib/rep-scope";
import { jobBilling } from "@/lib/estimates";

// What accounting bills a ticket from (Denise 12/4/26): the job, its linked estimate
// (number, quantity, price, lines, change orders, the estimate PDF) and suggested lines.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await staffSession();
  if (!session) return denied();
  const prisma: any = (await import("@/lib/prisma")).default;
  const { id } = await params;
  if (!(await repCanJob(prisma, session, id))) return notYours();
  const b = await jobBilling(prisma, id);
  if (!b) return NextResponse.json({ error: "Job not found" }, { status: 404 });
  return NextResponse.json(b);
}
