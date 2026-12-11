import { NextResponse } from "next/server";

// Shared by the customer's form routes: is this link still good?
const bad = (error: string, status = 400, extra: Record<string, unknown> = {}) => NextResponse.json({ error, ...extra }, { status });

export async function findOpenApp(prisma: any, token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return { error: bad("This link isn't valid. Please use the link in your email.", 404) };
  const a = await prisma.creditApp.findUnique({ where: { token } });
  if (!a) return { error: bad("This link isn't valid. Please use the link in your email.", 404) };
  if (a.status === "submitted") return { error: bad("Thank you. This credit application has already been sent to C&D.", 409, { submitted: true }) };
  if (a.status === "cancelled") return { error: bad("This link has been turned off. Please call C&D at 727-572-9999 for a new one.", 410) };
  if (new Date(a.expiresAt) < new Date()) return { error: bad("This link has expired. Please call C&D at 727-572-9999 or reply to the email for a new one.", 410) };
  return { app: a };
}
