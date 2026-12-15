// Ship-to check (Benjy 12/14/26, Excel Print Pack job 263687): the job ticket said blind ship to
// the broker's customer in Nevada, the shipment had the broker's own office in New Jersey, and that
// address went out in the "order shipped" email. This only WARNS; it never blocks or changes anything.
//
// FileMaker tickets keep Delivery To as one long line with instructions mixed in ("BLIND SHIP ...
// 783 Cimarron Court Mesquite, NV 89027 SEND COC ..."), so the two texts are never compared whole:
// only the ZIP codes (and, with no ZIP on one side, the street numbers) are.
// Client-safe: no imports.

const zips = (s: string): string[] => {
  const t = String(s || "");
  // A ZIP right after a state ("NV 89027", "NJ, 08701") is certain; a bare 5-digit number may be a street number.
  const sure = [...t.matchAll(/\b[A-Za-z]{2}\.?,?\s+(\d{5})(?:-\d{4})?\b/g)].map((m) => m[1]);
  if (sure.length) return [...new Set(sure)];
  const any = [...t.matchAll(/\b(\d{5})(?:-\d{4})?\b(?!\s+[A-Za-z0-9]+\s+(?:st|street|ave|avenue|rd|road|blvd|dr|drive|ct|court|ln|lane|way|hwy|pkwy)\b)/gi)].map((m) => m[1]);
  return any.length ? [any[any.length - 1]] : [];
};
const streetNumbers = (s: string): string[] =>
  [...String(s || "").matchAll(/\b(\d{1,6})\s+(?:[NSEW]\.?\s+)?[A-Za-z0-9.]+(?:\s+[A-Za-z0-9.]+){0,3}?\s+(?:st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ct|court|ln|lane|way|hwy|highway|pkwy|parkway|pl|place|cir|circle|ter|terrace|trl|trail)\b/gi)].map((m) => m[1]);

/** One short line for the ticket's address in the warning. */
const brief = (s: string) => String(s || "").replace(/\s+/g, " ").trim().slice(0, 240);

/**
 * Null when the shipment's ship-to agrees with the job ticket's Delivery To, or when there is not
 * enough on either side to tell. Otherwise a plain sentence for the person shipping.
 */
export function shipToWarning(ticketDeliveryTo: string | null | undefined, shipTo: string | null | undefined): string | null {
  const ticket = String(ticketDeliveryTo || "").split("\n").filter((l) => !/^Shipping:/i.test(l)).join("\n").trim();
  const ship = String(shipTo || "").trim();
  if (!ticket || !ship) return null;
  const tz = zips(ticket), sz = zips(ship);
  let differs: boolean | null = null;
  if (tz.length && sz.length) differs = !sz.some((z) => tz.includes(z));
  else {
    const tn = streetNumbers(ticket), sn = streetNumbers(ship);
    if (tn.length && sn.length) differs = !sn.some((n) => tn.includes(n));
  }
  if (!differs) return null;
  return `This ship-to does not match the job ticket. The ticket's Delivery To says: ${brief(ticket)}`;
}
