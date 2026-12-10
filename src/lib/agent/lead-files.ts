// Files a customer uploaded with the website form (Benjy 12/10/26, Brambles Bend).
// The link used to sit only in intakeRaw: not on the lead card, not in Mary's email,
// so she asked for artwork we already had and Jessica asked the customer to resend it.
// Now the upload becomes an Attachment on the lead, and Mary gets the link.
// Only our own website storage counts. A link typed into a form is never passed to staff.

export const WEBSITE_UPLOADER = "Customer (website)";

/** "Brian-Box-2-qXfFdQqUuKfwU4j213EbYBIBjVYNpY.pdf" -> "Brian-Box-2.pdf" (storage adds the random part). */
export function uploadName(url: string): string {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split("/").pop() || "");
    return last.replace(/-[A-Za-z0-9]{20,}(\.[A-Za-z0-9]{2,5})$/, "$1") || "Uploaded file";
  } catch { return "Uploaded file"; }
}

/** Put the customer's uploaded file on the lead card. Safe to call twice. Never throws. */
export async function attachUpload(prisma: any, leadId: string, url: string): Promise<void> {
  if (!url) return;
  try {
    if (await prisma.attachment.findFirst({ where: { leadId, url }, select: { id: true } })) return;
    let fileSize: number | null = null;
    try {
      const r = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(4000) });
      fileSize = r.ok ? Number(r.headers.get("content-length")) || null : null;
    } catch { /* size is only for show */ }
    await prisma.attachment.create({ data: { leadId, kind: "artwork", name: uploadName(url), url, fileSize, uploadedByName: WEBSITE_UPLOADER, notes: "Uploaded with the website request" } });
  } catch (e) { console.error("[Godzilla INTAKE] could not attach the uploaded file", leadId, e); }
}

export async function leadUploads(prisma: any, leadId: string): Promise<{ name: string; url: string }[]> {
  try {
    return await prisma.attachment.findMany({ where: { leadId, uploadedByName: WEBSITE_UPLOADER }, select: { name: true, url: true }, orderBy: { createdAt: "asc" }, take: 5 });
  } catch { return []; }
}

/** The link(s), for an email to Mary. Empty when the customer uploaded nothing. */
export function uploadsHtml(files: { name: string; url: string }[]): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return files.length ? `<p><strong>Artwork from the customer:</strong> ${files.map((f) => `<a href="${esc(f.url)}">${esc(f.name)}</a>`).join(", ")}</p>` : "";
}

/** Is this missing-spec line just asking for the artwork itself? ("Artwork size" is a real question, so it isn't.) */
export const asksForArtwork = (item: string) =>
  /^\W*(?:(?:the|your|a|an|any|final|finished|print[- ]?ready|customer'?s?)\s+)*(?:art\s?work|art files?|design files?|mock-?ups?)\b(?!\s+(?:size|dimension))/i.test(item);

/** Mary says she needs the art, and nothing else. A different, editable or fixed file is a real ask for the customer. */
export const maryJustNeedsUpload = (reason: string) =>
  /\bart\s?work\b|\bart\b|\bpdf\b|design file/i.test(reason) &&
  !/native|editable|vector|layered|illustrator|\.ai\b|resolution|low[- ]res|high[- ]res|corrupt|open the|can'?t open|different|updated|revised|new art|correct|dieline|sample|size|dimension|quantit|stock|board|coating|finish|colou?r/i.test(reason);
