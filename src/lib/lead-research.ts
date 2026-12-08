// Company profile research for a lead (Simon 12/7/26). When a rep imports leads,
// Godzilla looks each brand up on the web and fills the lead's Company profile:
// is it a packaging fit for C&D, what packaging to pitch, where they manufacture,
// where the headquarters is, and any affiliated companies. Never phone numbers:
// reps enrich the right number when they work the lead.
import { getClaude } from "@/lib/agent/claude";

const MODEL = "claude-opus-4-8";

// ARCHIVED 12/8/26 (Benjy): one 59-row import with research on used up the whole
// Anthropic balance in ~25 minutes. Off unless LEAD_RESEARCH_ENABLED=true is set
// on Vercel. Profiles already researched still show on the lead.
export const leadResearchOn = () => process.env.LEAD_RESEARCH_ENABLED === "true";

const RESEARCH_SYSTEM = `You research a company for the sales team at C&D Printing & Packaging (St. Petersburg, Florida). C&D makes folding cartons and paperboard boxes (offset Komori presses, die cutting, folder-gluing, foil, embossing, coating), commercial print (brochures, mailers, labels, inserts) and digital print. C&D does NOT make corrugated shipping boxes, flexible film, glass, plastic or metal containers.

Use web search to find, about this company:
1. What they sell, and whether their products ship in retail packaging C&D can make (folding cartons, sleeves, inserts, printed labels or leaflets). Be honest: a services firm, a B2B company with no retail packaging, or a company that only uses corrugated or bottles with no carton is a poor fit.
2. The packaging they likely use today and what C&D could pitch (carton styles, inserts, sleeves, display boxes, labels).
3. Where they manufacture or who makes their products (own plant, co-manufacturer, contract packer, overseas), with locations.
4. Where the corporate headquarters / main office is (city, state).
5. Parent company, sister brands, subsidiaries, or the co-manufacturer they share with others.
Use the company website, LinkedIn, press releases, FDA/state registrations, Amazon or retail listings. Say "not found" rather than guessing. Do not collect phone numbers.`;

const JSON_SYSTEM = `Turn research notes into STRICT JSON only, no prose, no markdown fences:
{"fit":"good|maybe|poor","fitWhy":"one sentence","pitch":"what packaging C&D should pitch and why, 1-3 sentences","manufacturing":"where/who makes their products, or 'Not found'","hq":"City, ST (and country if not US), or 'Not found'","hqCity":"city or empty","hqState":"2-letter US state or empty","affiliates":"parent, sister brands, subsidiaries, or 'None found'","summary":"2-4 sentence company summary: what they sell, size signals, channels","website":"https://... or empty","endMarket":"e.g. Nutraceuticals, Skincare, Food & Beverage, Pet, Cannabis, Cosmetics, Pharma, Consumer goods, or empty","sources":[{"title":"...","url":"https://..."}]}
Use only facts in the notes. No phone numbers anywhere. Keep each text field under 400 characters.`;

const PHONE = /(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
const clean = (v: unknown, max = 600) => {
  const s = String(v ?? "").replace(PHONE, "").replace(/\s{2,}/g, " ").trim().slice(0, max);
  return s || null;
};
const US = /^[A-Z]{2}$/;

export type Profile = {
  fit: "good" | "maybe" | "poor" | null; fitWhy: string | null; pitch: string | null; manufacturing: string | null; hq: string | null;
  hqCity: string | null; hqState: string | null; affiliates: string | null; summary: string | null; website: string | null; endMarket: string | null;
  sources: { title: string; url: string }[];
};

/** Research one company on the web. Null if AI isn't configured or nothing came back. */
export async function researchCompany(input: { name: string; website?: string | null; city?: string | null; state?: string | null; notes?: string | null }): Promise<Profile | null> {
  if (!leadResearchOn()) return null;
  const claude = getClaude();
  if (!claude) return null;
  const user = `Company: ${input.name}${input.website ? `\nWebsite: ${input.website}` : ""}${input.city || input.state ? `\nLocation given: ${[input.city, input.state].filter(Boolean).join(", ")}` : ""}${input.notes ? `\nFrom the rep's import sheet: ${String(input.notes).slice(0, 600)}` : ""}`;
  const msgs: any[] = [{ role: "user", content: user }];
  let notes = "";
  const urls: { title: string; url: string }[] = [];
  for (let i = 0; i < 4; i++) {
    const r: any = await claude.messages.create({ model: MODEL, max_tokens: 3000, system: RESEARCH_SYSTEM, tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 6 } as any], messages: msgs });
    for (const c of r.content || []) {
      if (c.type === "text") {
        notes += c.text + "\n";
        for (const cit of c.citations || []) if (cit.url && !urls.some((u) => u.url === cit.url)) urls.push({ title: String(cit.title || cit.url).slice(0, 120), url: cit.url });
      }
    }
    if (r.stop_reason === "pause_turn") { msgs.push({ role: "assistant", content: r.content }); continue; }
    break;
  }
  if (!notes.trim()) return null;
  const f: any = await claude.messages.create({ model: MODEL, max_tokens: 1500, system: JSON_SYSTEM, messages: [{ role: "user", content: `Company: ${input.name}\n\nResearch notes:\n${notes.slice(0, 16000)}\n\nSources seen:\n${urls.map((u) => `${u.title} ${u.url}`).join("\n")}` }] });
  const text = (f.content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n");
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let j: any;
  try { j = JSON.parse(m[0]); } catch { return null; }
  const fit = ["good", "maybe", "poor"].includes(j.fit) ? j.fit : null;
  const st = String(j.hqState || "").trim().toUpperCase();
  const site = String(j.website || "").trim();
  const sources = (Array.isArray(j.sources) && j.sources.length ? j.sources : urls)
    .filter((s: any) => /^https?:\/\//.test(String(s?.url || ""))).slice(0, 8).map((s: any) => ({ title: String(s.title || s.url).slice(0, 120), url: String(s.url).slice(0, 400) }));
  return {
    fit, fitWhy: clean(j.fitWhy, 300), pitch: clean(j.pitch), manufacturing: clean(j.manufacturing), hq: clean(j.hq, 200),
    hqCity: clean(j.hqCity, 80), hqState: US.test(st) ? st : null, affiliates: clean(j.affiliates), summary: clean(j.summary, 900),
    website: /^https?:\/\/[^\s]+\.[a-z]{2,}/i.test(site) ? site.slice(0, 200) : null, endMarket: clean(j.endMarket, 80), sources,
  };
}

/** Research a lead and store its Company profile. Fills blank city/state/website/end market; never overwrites what the rep entered. */
export async function researchLead(prisma: any, leadId: string): Promise<{ ok: boolean; error?: string; lead?: any }> {
  if (!leadResearchOn()) return { ok: false, error: "Company research is turned off" };
  const l = await prisma.lead.findUnique({ where: { id: leadId }, select: { id: true, companyName: true, website: true, city: true, state: true, endMarket: true, commentary: true } });
  if (!l) return { ok: false, error: "Lead not found" };
  await prisma.lead.update({ where: { id: leadId }, data: { profileStatus: "queued" } });
  let p: Profile | null = null;
  try { p = await researchCompany({ name: l.companyName, website: l.website, city: l.city, state: l.state, notes: l.commentary }); }
  catch (e) { console.error("[Godzilla] lead research failed", leadId, (e as Error).message); }
  if (!p) {
    await prisma.lead.update({ where: { id: leadId }, data: { profileStatus: "failed", profileAt: new Date() } });
    return { ok: false, error: getClaude() ? "Research came back empty. Try again." : "AI is not configured" };
  }
  const lead = await prisma.lead.update({
    where: { id: leadId },
    data: {
      profileFit: p.fit, profileFitWhy: p.fitWhy, profilePitch: p.pitch, profileManufacturing: p.manufacturing, profileHq: p.hq,
      profileAffiliates: p.affiliates, profileSummary: p.summary, profileSources: JSON.stringify(p.sources), profileStatus: "done", profileAt: new Date(),
      ...(!l.website && p.website ? { website: p.website } : {}),
      ...(!l.city && p.hqCity ? { city: p.hqCity } : {}),
      ...(!l.state && p.hqState ? { state: p.hqState } : {}),
      ...(!l.endMarket && p.endMarket ? { endMarket: p.endMarket } : {}),
    },
    select: PROFILE_SELECT,
  });
  return { ok: true, lead };
}

export const PROFILE_SELECT = {
  id: true, website: true, city: true, state: true, endMarket: true,
  profileFit: true, profileFitWhy: true, profilePitch: true, profileManufacturing: true, profileHq: true, profileAffiliates: true,
  profileSummary: true, profileSources: true, profileStatus: true, profileAt: true,
};
