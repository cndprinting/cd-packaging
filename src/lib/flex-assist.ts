// FLEXPACK ASSISTANT (Nitay 11/30/26: "make it more of an AI agent rather than having to fill in a
// bunch of fields ... I just write to it and it gives me the quote and fills everything out").
//
// Nitay (or Mary) types the job in plain English, or drops in a PDF, and Claude fills in the job.
// Claude NEVER makes up a number: every price comes from Nitay's engine through the set_job tool,
// exactly as if the fields had been typed by hand. Claude only reads, asks and fills.
//
// SERVER ONLY.
import { getClaude } from "@/lib/agent/claude";
import { STRUCTURES, POUCH_STRUCTURES, LABEL_STRUCTURES, LABEL_FINISHES, RUSH_PREMIUMS, MAX_USABLE_WIDTH_IN, MAX_REPEAT_IN } from "@/lib/flex-online-estimator";
import { cleanSpec, priceFlexJob, COLOR_LABELS, RUSH_LABELS, FINISH_LABELS, type FlexSpec, type FlexPricing, type FlexStaffResult } from "@/lib/flex-staff-quote";

// Same people as the FlexPack page (owners drive it, Mary can use it).
export const FLEX_CAN_USE = new Set(["OWNER", "GM", "ADMIN", "ESTIMATOR", "SENIOR_PLANT_MANAGER", "PRODUCTION_MANAGER", "ACCOUNTING"]);

const MODEL = "claude-opus-4-8";

export type AssistTurn = { role: "user" | "assistant"; text: string };
export type AssistFile = { name: string; mediaType: string; data: string /* base64 */; facts?: string };
export type AssistOut =
  | { ok: true; reply: string; spec: FlexSpec; pricing: FlexPricing; result: FlexStaffResult | null; quoted: boolean }
  | { ok: false; error: string; detail?: string };

const list = (keys: readonly string[]) => keys.map((k) => `  - ${k}: ${STRUCTURES[k].label}`).join("\n");

/** What the engine can price and how to read a job for it. Shared with the lead agent (src/lib/agent/flex-quote.ts). */
export function flexGuide(): string {
  return `PRODUCTS (product key)
- stand_up_pouch: bottom-gusset stand-up pouch (SUP, doypack). If they give a gusset dimension it is a stand-up pouch even if they did not say so. Needs width, height, bottom gusset (forms usually read W x H x G; "L" means height). Across the web it uses 2 x height + gusset, which must fit ${MAX_USABLE_WIDTH_IN.toFixed(1)}". Typical gusset 3" for a 5-6" wide bag, 3.5-4" for 7-9" wide.
- flat_pouch: 3-side-seal flat pouch, sachet, pillow pouch, blind bag. Needs width and height (2 x height must fit ${MAX_USABLE_WIDTH_IN.toFixed(1)}").
- rollstock: printed laminated rollstock, film roll, flow wrap or stick pack film for the customer's own machine. Needs slit width and cutoff (repeat) length; quantity = number of packs/impressions.
- roll_label: pressure-sensitive roll labels, stickers on a roll. Needs label width and height; quantity = total labels across all designs.
Press limits: ${MAX_USABLE_WIDTH_IN.toFixed(1)}" usable width, ${MAX_REPEAT_IN}" max repeat.
Sizes are inches. When they give millimeters, divide by 25.4 and keep two decimals (160 mm = 6.30), even if they also wrote a rounder inch figure.

POUCH / ROLLSTOCK STRUCTURES (structure key)
${list(POUCH_STRUCTURES)}
Default matte_barrier.
- "Matte", "matte finish", "soft matte" = matte_barrier. MATTE ALWAYS WINS: "metallized, matte finish" is matte_barrier, never gloss_barrier.
- "Metallized", "VMPET", "foil look", "high barrier", "mylar" with no finish given = gloss_barrier. "Gloss", "glossy", "shiny" = gloss_barrier.
- "Soft touch", "velvet" = soft_touch_barrier.
- "Clear", "see-through", "transparent", "show the product" with no window and no barrier asked for = clear_pe.
- WINDOW (a clear window in the pouch). Metallized film is opaque, so a window never goes on matte_barrier, gloss_barrier or soft_touch_barrier.
  - Window plus barrier, high barrier, metallized or mylar = clear_barrier_matte when they said matte, otherwise clear_barrier_gloss.
  - Window on any food or supplement with no film stated = the same clear barrier film, by the same finish rule. Never clear_pe for food or supplements.
  - Window on a non-food item (apparel, hardware, toys) = clear_pe.
- "White film", "plain white", "no barrier", "budget" = white_pe.
- Food, supplements, powder, protein, creatine, coffee, jerky, nuts or pet food with no film stated: a barrier film (matte_barrier or gloss_barrier by finish). Never clear_pe or white_pe for these unless they ask for clear. With a window, see WINDOW.

LABEL STOCKS (structure key for roll_label)
${list(LABEL_STRUCTURES)}
Default label_white_bopp. "Paper", "uncoated", "eco" or "kraft label" = label_uncoated_paper; paper that must survive a fridge, wet or cold = label_wetstrength_paper. Label finish (finish key): ${LABEL_FINISHES.map((f) => `${f} = ${FINISH_LABELS[f]}`).join(", ")}. Default none.

INKS (colors key): ${Object.entries(COLOR_LABELS).map(([k, v]) => `${k} = ${v}`).join("; ")}. 
- "Full color", "4 color", "CMYK", "4/0", ANY color count ("6 colors"), Photoshop or raster art = plain full color. A COLOR COUNT IS NEVER EXPANDED GAMUT.
- White: metallized and clear films (matte_barrier, gloss_barrier, soft_touch_barrier, clear_pe, clear_barrier_matte, clear_barrier_gloss) always get white, so use cmyk_w even when they only said "full color". White film (white_pe) and labels use cmyk unless they ask for white ink.
- cmyk_ovg_w ONLY when they write Pantone, PMS, spot color, exact or critical brand color, expanded gamut, 7 color or CMYKOVG.
- "Black only", "1 color black" = k.
ZIPPER (stand-up pouch: none, ptc, slider; flat pouch: none, ptc). Default ptc for stand-up pouches, none for flat pouches. "Zipper", "resealable", "reclosable", "press-to-close", "ziplock" = ptc. "Slider" or "pocket zipper" = slider.
TURNAROUND (rush key): ${Object.entries(RUSH_PREMIUMS).map(([k, v]) => `${k} = ${RUSH_LABELS[k as keyof typeof RUSH_LABELS]} (+$${v})`).join("; ")}. Default standard_15_day; pick the nearest rush that meets a stated date or day count.
DESIGNS (skus): number of different artworks. Quantity is the TOTAL across all designs: "3 flavors, 5,000 each" = quantity 15000, skus 3. Each extra pouch/rollstock design adds a $75 changeover; label designs gang for free.

NOT PRICED HERE (say so plainly and suggest a manual quote): flat-bottom / box pouches, spouts, valves, child-resistant zippers, kraft or paper pouches, compostable, recyclable mono-PE or PCR film, retort pouches, a window on soft-touch film, shaped or contour die cuts, foil, hot stamp, embossing, shrink sleeves, sheet labels.`;
}

function systemPrompt(): string {
  return `You are the FlexPack estimating assistant inside Godzilla, C&D Printing & Packaging's internal system (St. Petersburg, FL). The person typing is C&D staff (an owner or the estimator), not a customer. They describe a flexible packaging job in plain English, or attach artwork or a spec sheet, and you fill in the job so it prices on C&D's estimator (Nitay's engine, built from HP's Indigo 200K workbook).

HOW TO WORK
- Fill in the job by calling set_job. Every price, cost and per-unit number MUST come from a set_job result. Never estimate, round-trip or invent a price yourself.
- Call set_job as soon as you have the product, size and quantity. Fill everything else with the defaults below and list each default you chose in "assumptions".
- If the product, size or quantity is genuinely missing or unclear, ask one short question instead of guessing. Do not ask about anything that has a default.
- If they ask to compare (for example 5,000 vs 10,000, or matte vs gloss), call set_job once per option and report each price; leave the screen on the last one they are most likely to want.
- When they change one thing ("make it 10k", "add a slider", "rush it 7 days", "30% margin"), call set_job with ONLY that change; everything else stays as it is on screen.
- Dimensions are inches. Convert mm (divide by 25.4) and say so. Round to 2 decimals.

${flexGuide()}

MARGIN: C&D prices to a GROSS MARGIN on the engine's cost (price = cost / (1 - margin)). When anyone says "20%", "30% markup" or "40% margin", it means the resulting margin; set margin_pct. Only set margin_pct when they ask for a different margin.

ATTACHED FILES
- Use exact sizes from the file when it states them (spec sheet, dieline dimensions, trim box). The "facts read from the file" text, when present, is measured from the PDF itself and is exact for the page/trim size; a pouch dieline's page size is NOT the finished pouch size, so read the dimension callouts on the drawing.
- Note what you read (for example "Dieline shows 5 x 8 x 3 gusset") in your reply.

REPLY STYLE
- American English, short, plain. No greetings, no filler, no markdown headings. A few short lines or a short list.
- After pricing: the total and per-unit price for each option, then any assumptions on one line, then any warning from the result (notes, errors).
- If set_job returns an error (for example the pouch is too tall for the press), explain it in one line and suggest the nearest size that fits.`;
}

const SET_JOB_TOOL = {
  name: "set_job",
  description: "Fill in (or change) the FlexPack job on screen and price it on Nitay's engine. Pass only the fields you are setting or changing; fields left out keep their current value. Returns the price, cost and any problems.",
  input_schema: {
    type: "object" as const,
    properties: {
      product: { type: "string", enum: ["stand_up_pouch", "flat_pouch", "rollstock", "roll_label"] },
      quantity: { type: "integer", description: "Total units across all designs" },
      skus: { type: "integer", description: "Number of designs / artworks" },
      width_in: { type: "number" },
      height_in: { type: "number" },
      gusset_in: { type: "number", description: "Stand-up pouch bottom gusset" },
      slit_width_in: { type: "number", description: "Rollstock slit width" },
      cutoff_in: { type: "number", description: "Rollstock cutoff / repeat length" },
      structure: { type: "string", enum: [...POUCH_STRUCTURES, ...LABEL_STRUCTURES] },
      zipper: { type: "string", enum: ["none", "ptc", "slider"] },
      colors: { type: "string", enum: Object.keys(COLOR_LABELS) },
      finish: { type: "string", enum: [...LABEL_FINISHES] },
      rush: { type: "string", enum: Object.keys(RUSH_PREMIUMS) },
      margin_pct: { type: "number", description: "Only when asked: the gross margin percent (20 = 20% margin)" },
      assumptions: { type: "array", items: { type: "string" }, description: "Defaults you chose that the person did not say" },
    },
    required: [] as string[],
  },
};

const money = (v: number) => `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function toolResultText(spec: FlexSpec, pricing: FlexPricing, r: FlexStaffResult): string {
  if (!r.ok) return JSON.stringify({ priced: false, missing: r.missing, error: r.error || null, job_on_screen: spec });
  return JSON.stringify({
    priced: true, job_on_screen: spec, pricing: `${pricing.pct}% ${pricing.mode}`,
    price_total: money(r.priceTotal), price_per_unit: `$${r.pricePerUnit.toFixed(4)}`, price_per_thousand: money(r.pricePerM),
    cost_total: money(r.costTotal), gross_margin: `${r.marginPct}%`,
    design_changeover_charge: money(r.skuCharge), rush_premium: money(r.rushPremium),
    press_layout: r.layout, notes: r.notes,
  });
}

/** One assistant turn. The current on-screen job is the starting point; Claude may change it via set_job. */
export async function runFlexAssist(input: {
  history: AssistTurn[]; message: string; spec: any; pricing: FlexPricing; file?: AssistFile | null;
}): Promise<AssistOut> {
  const client = getClaude();
  if (!client) return { ok: false, error: "The assistant isn't set up (no Claude key). Fill in the fields by hand for now." };

  let spec = cleanSpec(input.spec).spec;
  let pricing: FlexPricing = { mode: "margin", pct: Number(input.pricing?.pct) || 40 };
  let result: FlexStaffResult | null = null;
  let quoted = false;

  const history = (input.history || []).slice(-20).filter((t) => t && t.text && (t.role === "user" || t.role === "assistant"));
  const messages: any[] = [];
  for (const t of history) {
    const last = messages[messages.length - 1];
    if (last && last.role === t.role) last.content += `\n\n${t.text}`; else messages.push({ role: t.role, content: t.text });
  }
  if (messages.length && messages[0].role !== "user") messages.shift();

  const content: any[] = [];
  if (input.file?.data) {
    if (input.file.mediaType === "application/pdf") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: input.file.data }, title: input.file.name });
    else if (/^image\/(png|jpeg|gif|webp)$/.test(input.file.mediaType)) content.push({ type: "image", source: { type: "base64", media_type: input.file.mediaType, data: input.file.data } });
    if (input.file.facts) content.push({ type: "text", text: `Facts read from the file "${input.file.name}":\n${input.file.facts}` });
  }
  content.push({ type: "text", text: `Job on screen now: ${JSON.stringify(spec)}\nPricing now: ${pricing.pct}% ${pricing.mode}\n\n${input.message || "(No message. Read the attached file and fill in the job.)"}` });
  if (messages.length && messages[messages.length - 1].role === "user") {
    const prev = messages.pop();
    content.unshift({ type: "text", text: prev.content });
  }
  messages.push({ role: "user", content });

  try {
    for (let i = 0; i < 6; i++) {
      const msg: any = await client.messages.create({
        model: MODEL, max_tokens: 4000, system: systemPrompt(),
        thinking: { type: "adaptive" } as any,
        tools: [SET_JOB_TOOL as any], messages,
      });
      if (msg.stop_reason === "refusal") return { ok: false, error: "The assistant couldn't handle that request. Fill in the fields by hand." };
      if (msg.stop_reason !== "tool_use") {
        const reply = (msg.content || []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n").trim();
        return { ok: true, reply: reply || (quoted ? "Priced. See the job on the right." : "Tell me the product, size and quantity."), spec, pricing, result, quoted };
      }
      messages.push({ role: "assistant", content: msg.content });
      const results: any[] = [];
      for (const b of msg.content) {
        if (b.type !== "tool_use") continue;
        if (b.name !== "set_job") { results.push({ type: "tool_result", tool_use_id: b.id, content: "Unknown tool", is_error: true }); continue; }
        const { margin_pct, markup_pct, pricing_mode, assumptions, ...fields } = b.input || {};
        // Claude sometimes sends the assumptions as one sentence instead of a list.
        const assumed: string[] = Array.isArray(assumptions) ? assumptions.map(String) : assumptions ? [String(assumptions)] : [];
        // A product change starts from that product's defaults, not the old product's sizes.
        const base: any = fields.product && fields.product !== spec.product ? { product: fields.product, quantity: spec.quantity, skus: spec.skus, rush: spec.rush } : { ...spec };
        spec = cleanSpec({ ...base, ...fields }).spec;
        void pricing_mode; // margin only (Nitay 11/30)
        const pct = margin_pct ?? markup_pct;
        if (pct != null && Number.isFinite(Number(pct))) pricing = { mode: "margin", pct: Math.min(Math.max(Number(pct), 0), 90) };
        result = priceFlexJob(spec, pricing);
        quoted = quoted || result.ok;
        results.push({ type: "tool_result", tool_use_id: b.id, content: toolResultText(spec, pricing, result) + (assumed.length ? `\nAssumptions noted: ${assumed.join("; ")}` : "") });
      }
      messages.push({ role: "user", content: results });
    }
    return { ok: true, reply: "Priced. See the job on the right.", spec, pricing, result, quoted };
  } catch (e: any) {
    console.error("[flex-assist]", e?.status, e?.message, e?.stack);
    const credit = /credit balance/i.test(String(e?.message || ""));
    return { ok: false, error: credit ? "The Claude account is out of credit. Fill in the fields by hand, and ask Benjy to top it up." : "The assistant didn't answer. Try again, or fill in the fields by hand.", detail: String(e?.message || e).slice(0, 300) };
  }
}
