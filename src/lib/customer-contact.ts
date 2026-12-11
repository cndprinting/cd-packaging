// Who to fill in on an outgoing customer email (Benjy 12/11/26). Shared by C&D Industries
// estimates and credit applications.

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
/** Their email, never one of ours. */
export const theirEmail = (v: unknown) => { const e = String(v || "").split(/[,;]/)[0].trim().toLowerCase(); return EMAIL.test(e) && !e.endsWith("@cndprinting.com") ? e : null; };

/**
 * Who to fill in (Benjy 12/11/26): whoever the last C&D Industries estimate went to, then the
 * contact on file. No email on file: their newest invoice, shipment or pipeline card.
 */
export async function withContact(prisma: any, found: any[]) {
  const ids = found.map((c) => c.id);
  if (!ids.length) return [];
  const has = { companyId: { in: ids }, contactEmail: { contains: "@" } }, pick = { companyId: true, contactEmail: true }, newest = { createdAt: "desc" as const };
  const [cdi, inv, ship, leads] = await Promise.all([
    prisma.cdiOrder.findMany({ where: has, select: { ...pick, contactName: true }, orderBy: { updatedAt: "desc" } }),
    prisma.invoice.findMany({ where: has, select: pick, orderBy: newest }),
    prisma.shipment.findMany({ where: has, select: { ...pick, contactName: true }, orderBy: newest }),
    prisma.lead.findMany({ where: { contactEmail: { contains: "@" }, OR: [{ companyId: { in: ids } }, ...found.map((c) => ({ companyName: { equals: c.name, mode: "insensitive" } }))] }, select: { ...pick, companyName: true, contactName: true }, orderBy: newest }),
  ]);
  return found.map(({ contacts, ...c }) => {
    const mine = (rows: any[]) => rows.find((x) => (x.companyId ? x.companyId === c.id : String(x.companyName || "").toLowerCase() === c.name.toLowerCase()) && theirEmail(x.contactEmail));
    const last = mine(cdi), onFile = contacts.find((x: any) => theirEmail(x.email)), other = mine(inv) || mine(ship) || mine(leads);
    const name = last?.contactName || (last ? "" : onFile ? onFile.name : other?.contactName || contacts[0]?.name) || "";
    return { ...c, contactName: name, contactEmail: theirEmail(last?.contactEmail) || theirEmail(onFile?.email) || theirEmail(other?.contactEmail) || "" };
  });
}
