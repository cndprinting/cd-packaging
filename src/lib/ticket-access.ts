// Job tickets for the shipping team (Shayla 12/7/26): Shayla and Caden look tickets up
// to check something or find where a job is. Shipping logins see tickets read-only,
// unless their user has jobTicketEdit (Shayla, who helps Carrie and Kelsey).

/** True when this login may look at job tickets but not change them. */
export async function ticketViewOnly(prisma: any, session: { id: string; role: string } | null): Promise<boolean> {
  if (!session || session.role !== "SHIPPING") return false;
  const u = await prisma.user.findUnique({ where: { id: session.id }, select: { jobTicketEdit: true } }).catch(() => null);
  return !u?.jobTicketEdit;
}

export const VIEW_ONLY_ERROR = "You can view job tickets but not change them. Ask Carrie, Kelsey or Shayla.";
