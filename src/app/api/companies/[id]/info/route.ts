import { NextRequest, NextResponse } from "next/server";
import { repCompanyGuard } from "@/lib/rep-scope";
import { getSession } from "@/lib/session";

// Edit a customer's details and contacts (Denise 12/5/26: "how do we edit customer
// information once entered"). Name, phone, address, website, industry, FileMaker
// customer #, and the contact list. Invoices keep the name they were sent with.
const CUSTOMER_EDIT_ROLES = ["OWNER", "GM", "ADMIN", "CSR", "ACCOUNTING"];

const t = (v: unknown, max = 200) => {
  const s = String(v ?? "").trim().slice(0, max);
  return s || null;
};

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session || session.role === "CUSTOMER" || session.role === "VENDOR") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params; { const g = await repCompanyGuard(id); if (g) return g; }
  const prisma = (await import("@/lib/prisma")).default;
  if (!prisma) return NextResponse.json({ error: "Database not available" }, { status: 500 });
  const co = await prisma.company.findUnique({
    where: { id },
    select: { id: true, name: true, phone: true, website: true, industry: true, address: true, city: true, state: true, zip: true, customerNumber: true,
      contacts: { select: { id: true, name: true, email: true, phone: true, title: true, isPrimary: true }, orderBy: [{ isPrimary: "desc" }, { name: "asc" }] } } as any,
  });
  if (!co) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ company: co, canEdit: CUSTOMER_EDIT_ROLES.includes(session.role) });
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session || !CUSTOMER_EDIT_ROLES.includes(session.role)) return NextResponse.json({ error: "Customer details are edited by Customer Service, accounting or management" }, { status: 403 });
  const { id } = await params; { const g = await repCompanyGuard(id); if (g) return g; }
  const prisma = (await import("@/lib/prisma")).default;
  if (!prisma) return NextResponse.json({ error: "Database not available" }, { status: 500 });
  const b = await request.json().catch(() => ({}));
  const co = await prisma.company.findUnique({ where: { id }, select: { id: true, name: true } });
  if (!co) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const name = t(b.name);
  if (!name) return NextResponse.json({ error: "The customer needs a name" }, { status: 400 });
  if (name.toLowerCase() !== co.name.toLowerCase()) {
    const dup = await prisma.company.findFirst({ where: { id: { not: id }, type: "customer", name: { equals: name, mode: "insensitive" } }, select: { id: true } });
    if (dup) return NextResponse.json({ error: `Another customer is already named "${name}"` }, { status: 409 });
  }
  const state = t(b.state, 40);
  const contacts: any[] = Array.isArray(b.contacts) ? b.contacts.slice(0, 50) : [];
  for (const c of contacts) {
    if (c.remove) continue;
    if (!t(c.name)) return NextResponse.json({ error: "Every contact needs a name (or remove it)" }, { status: 400 });
    const e = t(c.email);
    if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return NextResponse.json({ error: `"${e}" is not a valid email` }, { status: 400 });
  }
  const primaryIdx = contacts.findIndex((c) => !c.remove && c.isPrimary);

  try {
    await prisma.$transaction(async (tx: any) => {
      await tx.company.update({ where: { id }, data: {
        name, phone: t(b.phone, 40), website: t(b.website), industry: t(b.industry, 80),
        address: t(b.address), city: t(b.city, 80), state: state ? state.toUpperCase() : null, zip: t(b.zip, 20), customerNumber: t(b.customerNumber, 40),
      } });
      for (let i = 0; i < contacts.length; i++) {
        const c = contacts[i];
        const data = { name: t(c.name)!, email: t(c.email)?.toLowerCase() || null, phone: t(c.phone, 40), title: t(c.title, 80), isPrimary: i === primaryIdx };
        if (c.id) {
          const own = await tx.contact.findFirst({ where: { id: String(c.id), companyId: id }, select: { id: true } });
          if (!own) continue;
          if (c.remove) await tx.contact.delete({ where: { id: own.id } });
          else await tx.contact.update({ where: { id: own.id }, data });
        } else if (!c.remove) {
          await tx.contact.create({ data: { ...data, companyId: id } });
        }
      }
      await tx.activityLog.create({ data: { userId: session.id, action: "CUSTOMER", details: `${name}: customer details edited by ${session.name}${name !== co.name ? ` (renamed from ${co.name})` : ""}` } });
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Could not save" }, { status: 400 });
  }
  return GET(request, { params: Promise.resolve({ id }) });
}
