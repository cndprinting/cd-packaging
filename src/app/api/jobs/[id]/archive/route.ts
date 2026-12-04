import { NextRequest } from "next/server";
import { archiveJob } from "@/lib/job-archive";

// POST { reason } -> cancel & archive; POST { restore: true } -> back on the working lists.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await request.json().catch(() => ({}));
  return archiveJob(id, String(b.reason || ""), !!b.restore);
}
