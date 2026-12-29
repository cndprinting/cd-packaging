// Reads an E&M estimate PDF (they are scans, no text layer) for the carton shipping estimate
// (Nitay 12/29/26). The AI only copies what is printed: trim size, paper and bindery per component
// and the quantity lines. All the math is in carton-shipping.ts. Returns null when the AI is
// unavailable; the rep can type the lines in by hand.
import { getClaude } from "@/lib/agent/claude";
import { parseTrim, paperGsm, isGlued, type CartonComponent } from "@/lib/carton-shipping";

export type CartonQuoteRead = {
  estimateNumber: string | null; customerName: string | null;
  components: (CartonComponent & { trimText: string; gsmKnown: boolean })[];
  quantities: number[];
  problems: string[];
};

const SYSTEM = `You read estimates printed by C&D Printing's E&M estimating system and copy out the lines needed to estimate shipping weight.
The layout is always the same: sections JOB DESCRIPTION, PROOFS, FINAL TRIM SIZE, PAPER, PRESS WORK, BINDERY, NOTES, DELIVERY, then lines like "QUANTITY: 1,000 - Price of $ 10,521.00".
Rules:
- Copy text exactly as printed, including fractions like "13 9/16 x 12 7/16". Never calculate, convert or guess. Use "" when a line is not there.
- components: one entry per component. A multi-component estimate names each one (for example Tray, Tuck Box, Sleeve, Folder) in front of its lines in every section; match the lines by that name. A single-item estimate has one component with name "".
- trimSize: that component's line under FINAL TRIM SIZE.
- paper: that component's lines under PAPER joined with a space, weight and grade line plus the BRAND line (for example "180 LB - Coated 1 Side BRAND:- 18pt C1S - COLOR:- White - FINISH:- C1S").
- bindery: that component's line under BINDERY.
- quantities: every QUANTITY line as a whole number, no commas.
Return ONLY a JSON object with exactly these keys: estimateNumber, customerName, components (array of {name, trimSize, paper, bindery}), quantities (array of numbers). No prose, no code fences.`;

export async function readCartonQuote(input: { base64: string; mediaType: string }): Promise<CartonQuoteRead | null> {
  const client = getClaude();
  if (!client) return null;
  const content: any[] = [];
  if (input.mediaType === "application/pdf") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: input.base64 } });
  else if (/^image\/(png|jpeg|gif|webp)$/.test(input.mediaType)) content.push({ type: "image", source: { type: "base64", media_type: input.mediaType, data: input.base64 } });
  else return null;
  content.push({ type: "text", text: "Copy out the shipping lines from this estimate now." });
  try {
    const msg: any = await client.messages.create({ model: "claude-opus-4-8", max_tokens: 2000, system: SYSTEM, messages: [{ role: "user", content }] } as any);
    const raw = (msg.content || []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("").trim();
    return fromRaw(JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)));
  } catch (e) {
    console.error("[carton-quote-reader] failed", e);
    return null;
  }
}

/** Turn the copied lines into numbers, and say plainly which ones could not be read. */
export function fromRaw(o: any): CartonQuoteRead {
  const s = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
  const problems: string[] = [];
  const list = Array.isArray(o?.components) ? o.components : [];
  const components = list.map((c: any, i: number) => {
    const name = s(c.name) || (list.length === 1 ? "Carton" : `Component ${i + 1}`);
    const trim = parseTrim(s(c.trimSize)), g = paperGsm(s(c.paper));
    if (!trim) problems.push(`${name}: could not read the trim size. Type it in.`);
    if (!g.known) problems.push(`${name}: paper "${s(c.paper) || "blank"}" is not on the weight list, so 350 gsm is used. Change it if you know the weight.`);
    return { name, widthIn: trim?.[0] || 0, lengthIn: trim?.[1] || 0, paper: s(c.paper).replace(/\s*BRAND:-.*$/i, "") || s(c.paper), gsm: g.gsm, glued: isGlued(s(c.bindery)), trimText: s(c.trimSize), gsmKnown: g.known };
  });
  const quantities = (Array.isArray(o?.quantities) ? o.quantities : []).map((q: any) => Math.round(Number(String(q).replace(/[^0-9.]/g, ""))) || 0).filter((q: number) => q > 0);
  if (!components.length) problems.push("No trim size or paper found on that file.");
  if (!quantities.length) problems.push("No quantity lines found. Type the quantities in.");
  return { estimateNumber: s(o?.estimateNumber) || null, customerName: s(o?.customerName) || null, components, quantities, problems };
}
