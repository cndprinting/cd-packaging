// Lead verification from free public sources (Simon 12/7/26, Benjy: "build the free one").
// One click (or a bulk run) checks that a lead is a real, active business, with a source
// link on every fact, and no AI and no paid services:
//   - the company website: loads, HTTPS, not parked or for sale, carries the company name,
//     its platform, latest copyright year, published address, social links and published
//     company inbox (info@, sales@ ... on its own domain only)
//   - a missing website is found from the contact's email domain or the company name
//   - the lead's email domain and city / state against the website
//   - FDA recalls (openFDA food + drug enforcement) and supplement labels on file (NIH DSLD)
// The Florida registry (Sunbiz) sits behind a bot check, so it's a one-click link for the rep,
// never scraped. Phone numbers are never collected (the reps enrich them), and nothing the
// rep typed is changed: found values are offered with a "Use it" button.
import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";

import type { Check, Source, Verdict, Verification } from "./lead-verify-shared";
export * from "./lead-verify-shared";

// ── Guards ────────────────────────────────────────────────────────────────────

/** US and international phone / fax numbers. ZIP codes, dates, years, street numbers and prices are left alone. */
const PHONE = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?|\b\d{3}[\s.-])\d{3}[\s.-]\d{4}\b|\+\d{1,3}(?:[\s.-]?\d{2,4}){2,5}\b|\b1[\s.-]?8(?:00|33|44|55|66|77|88)[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
export const noPhones = (s: string | null | undefined): string => String(s ?? "").replace(PHONE, "").replace(/\b(?:tel|phone|fax|ph|call(?: us)?)\s*[:.]?\s*(?=$|[,;|])/gi, "").replace(/\s{2,}/g, " ").replace(/\s+([,;])/g, "$1").replace(/([,;|])(\s*[,;|])+/g, "$1").replace(/^[\s,;|]+|[\s,;|]+$/g, "");

/** Strip phone numbers from every string in a value, all the way down (the last step before saving). */
export function scrub<T>(v: T): T {
  if (typeof v === "string") return noPhones(v) as T;
  if (Array.isArray(v)) return v.map(scrub) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrub(x)])) as T;
  return v;
}

/** Company inboxes only: a role address on the company's own domain, never a person's. */
const ROLE = /^(info|sales|hello|contact|contactus|support|orders?|wholesale|customerservice|customercare|service|admin|office|team|press|media|marketing|inquiries|inquiry|help|care)$/i;
export function companyInboxes(emails: string[], domain: string): string[] {
  const d = domain.replace(/^www\./, "").toLowerCase();
  return [...new Set(emails.map((e) => e.toLowerCase()))].filter((e) => { const [u, h] = e.split("@"); return ROLE.test(u) && (h === d || h?.endsWith(`.${d}`)); }).slice(0, 4);
}

/** Private, loopback, link-local and other non-public addresses: never fetched. */
export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224 || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
  }
  const x = ip.toLowerCase();
  if (x.startsWith("::ffff:")) return isPrivateIp(x.slice(7));
  return x === "::" || x === "::1" || x.startsWith("fc") || x.startsWith("fd") || x.startsWith("fe8") || x.startsWith("fe9") || x.startsWith("fea") || x.startsWith("feb") || x.startsWith("ff");
}

// ── Safe website fetch ────────────────────────────────────────────────────────

export type Page = { url: string; finalUrl: string; status: number; html: string; error?: string };
export type Fetcher = (url: string) => Promise<Page>;
const UA = "GodzillaLeadCheck/1.0 (C&D Printing & Packaging; +https://cndprinting.com)";

/** http/https only, public addresses only (checked at connect time, so redirects are covered too), 8 s, 2 MB, 5 redirects. */
export const safeFetch: Fetcher = async (start) => {
  let url = start;
  for (let hop = 0; hop < 6; hop++) {
    let u: URL;
    try { u = new URL(url); } catch { return { url: start, finalUrl: url, status: 0, html: "", error: "bad address" }; }
    if (u.protocol !== "http:" && u.protocol !== "https:") return { url: start, finalUrl: url, status: 0, html: "", error: "not http(s)" };
    if (net.isIP(u.hostname.replace(/^\[|\]$/g, "")) && isPrivateIp(u.hostname.replace(/^\[|\]$/g, ""))) return { url: start, finalUrl: url, status: 0, html: "", error: "private address" };
    const r = await new Promise<{ status: number; location?: string; body: string; error?: string }>((resolve) => {
      const lib = u.protocol === "https:" ? https : http;
      const req = lib.request(u, {
        method: "GET", timeout: 8000,
        headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.8" },
        // Every address the name resolves to must be public; checked when connecting, so a redirect
        // or a DNS answer that points inside can't slip through.
        lookup: (host: string, opts: any, cb: any) => {
          dns.lookup(host, { all: true }).then((addrs) => {
            const bad = addrs.find((a) => isPrivateIp(a.address));
            if (bad || !addrs.length) return cb(new Error("private address"));
            if (opts?.all) return cb(null, addrs);
            cb(null, addrs[0].address, addrs[0].family);
          }).catch((e) => cb(e));
        },
      } as any, (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location) { res.resume(); resolve({ status, location: res.headers.location, body: "" }); return; }
        const chunks: Buffer[] = []; let size = 0;
        res.on("data", (c: Buffer) => { size += c.length; if (size > 2 * 1024 * 1024) { req.destroy(); resolve({ status, body: Buffer.concat(chunks).toString("utf8") }); return; } chunks.push(c); });
        res.on("end", () => resolve({ status, body: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", (e) => resolve({ status, body: "", error: e.message }));
      });
      req.on("timeout", () => { req.destroy(); resolve({ status: 0, body: "", error: "timed out" }); });
      req.on("error", (e) => resolve({ status: 0, body: "", error: /private address/.test(e.message) ? "private address" : /ENOTFOUND|EAI_AGAIN/.test(e.message) ? "domain not found" : e.message.slice(0, 80) }));
      req.end();
    });
    if (r.location) { url = new URL(r.location, url).toString(); continue; }
    return { url: start, finalUrl: url, status: r.status, html: r.body, error: r.error };
  }
  return { url: start, finalUrl: url, status: 0, html: "", error: "too many redirects" };
};

// ── Name matching ─────────────────────────────────────────────────────────────

const LEGAL = /\b(inc|incorporated|llc|l\.l\.c|corp|corporation|co|company|ltd|limited|lp|llp|pa|pllc|the)\b\.?/gi;
const GENERIC = /\b(group|holdings|usa|us|international|intl|brands?|labs?|laboratories|nutrition|nutritionals|products|enterprises|industries|solutions|global)\b/gi;
/** Company name without LLC / Inc. / "The" / punctuation, lowercase: "The Sweet Tooth, LLC" -> "sweet tooth". */
export const coreName = (s: string | null | undefined) => String(s ?? "").toLowerCase().replace(/&/g, " and ").replace(/['’]/g, "").replace(LEGAL, " ").replace(/[^a-z0-9]+/g, " ").trim();
/** The brand part only: "Acme Nutrition Labs" -> "acme". Used as a fallback on the website, never for FDA matching. */
const brandName = (s: string) => coreName(s).replace(GENERIC, " ").replace(/\s+/g, " ").trim();
const squash = (s: string) => coreName(s).replace(/\s+/g, "");

/** pass: the site clearly carries the name; weak: partly; fail: no sign of it. */
export function nameOnSite(lead: string, site: { title?: string | null; siteName?: string | null; jsonLdName?: string | null; domain: string; text: string }): Check {
  const c = squash(lead), b = brandName(lead).replace(/\s+/g, "");
  if (!c) return "weak";
  const named = [site.title, site.siteName, site.jsonLdName].map((x) => squash(x || ""));
  const dom = site.domain.replace(/^www\./, "").split(".")[0].replace(/[^a-z0-9]/g, "");
  for (const k of new Set([c, b.length >= 4 ? b : c])) {
    if (named.some((n) => n && (n.includes(k) || (k.includes(n) && n.length >= 4)))) return "pass";
    if (dom && (dom.includes(k) || (k.includes(dom) && dom.length >= 4))) return "pass";
  }
  const words = (brandName(lead) || coreName(lead)).split(" ").filter((w) => w.length >= 3);
  const text = site.text.toLowerCase().replace(/['’]/g, "");
  if (words.length && words.every((w) => text.includes(w))) return "pass";
  if (words.some((w) => w.length >= 4 && (text.includes(w) || dom.includes(w)))) return "weak";
  return "fail";
}

// ── Reading a page ────────────────────────────────────────────────────────────

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
const PARKED = /(this domain (is|may be) for sale|buy this domain|domain is for sale|parked (free|domain)|hugedomains|sedoparking|dan\.com|afternic|godaddy\.com\/domainsearch|domain has expired|this domain has been registered|future home of|website coming soon|under construction|account suspended)/i;
const US_STATES: Record<string, string> = { alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT", virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY", "district of columbia": "DC" };
export const stateCode = (s: string | null | undefined): string | null => {
  const t = String(s ?? "").trim();
  if (/^[A-Za-z]{2}$/.test(t)) return t.toUpperCase();
  return US_STATES[t.toLowerCase()] || null;
};

export function readPage(html: string, finalUrl: string) {
  const head = html.slice(0, 400_000);
  const title = decode((head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/\s+/g, " ").trim()).slice(0, 160) || null;
  const meta = (p: string) => decode(head.match(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]*content=["']([^"']+)["']`, "i"))?.[1] || head.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${p}["']`, "i"))?.[1] || "").trim() || null;
  const siteName = meta("og:site_name");
  // schema.org Organization / LocalBusiness
  let jsonLdName: string | null = null, address: string | null = null, city: string | null = null, state: string | null = null;
  const sameAs: string[] = [];
  for (const m of head.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let j: any; try { j = JSON.parse(m[1].trim()); } catch { continue; }
    const nodes: any[] = (Array.isArray(j) ? j : j?.["@graph"] ? j["@graph"] : [j]).flat();
    for (const n of nodes) {
      const t = String(n?.["@type"] || "");
      if (!/Organization|LocalBusiness|Corporation|Store|Brand/i.test(t)) continue;
      jsonLdName ||= n.name ? String(n.name).slice(0, 120) : null;
      const a = Array.isArray(n.address) ? n.address[0] : n.address;
      if (a && typeof a === "object" && !address) {
        city = a.addressLocality ? String(a.addressLocality).slice(0, 60) : null;
        state = stateCode(a.addressRegion);
        address = [a.streetAddress, a.addressLocality, [a.addressRegion, a.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ").slice(0, 200) || null;
      }
      for (const s of [].concat(n.sameAs || [])) if (typeof s === "string") sameAs.push(s);
    }
  }
  const text = decode(head.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
  const platform = /cdn\.shopify\.com|Shopify\.theme/i.test(head) ? "Shopify" : /wp-content|wordpress/i.test(head) ? "WordPress" : /static\.wixstatic|wix\.com/i.test(head) ? "Wix" : /squarespace/i.test(head) ? "Squarespace" : /bigcommerce/i.test(head) ? "BigCommerce" : /webflow/i.test(head) ? "Webflow" : /godaddy|websitebuilder/i.test(head) ? "GoDaddy" : null;
  const years = [...text.matchAll(/(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?(20\d\d)/gi)].map((m) => Number(m[1])).filter((y) => y <= new Date().getFullYear() + 1);
  const links = [...head.matchAll(/href=["']([^"'#]+)["']/gi)].map((m) => decode(m[1]));
  const socials: { kind: string; url: string }[] = [];
  for (const l of [...links, ...sameAs]) {
    const k = /linkedin\.com\/company\//i.test(l) ? "LinkedIn" : /instagram\.com\/[^/?]+/i.test(l) ? "Instagram" : /facebook\.com\/[^/?]+/i.test(l) && !/sharer|share\.php/i.test(l) ? "Facebook" : /tiktok\.com\/@/i.test(l) ? "TikTok" : /(twitter|x)\.com\/[^/?]+/i.test(l) && !/intent|share/i.test(l) ? "X" : /amazon\.com\/(stores|shops)\//i.test(l) ? "Amazon store" : null;
    if (k && !socials.some((s) => s.kind === k) && /^https?:\/\//i.test(l)) socials.push({ kind: k, url: l.slice(0, 200) });
  }
  const emails = [...new Set([...links.filter((l) => /^mailto:/i.test(l)).map((l) => l.slice(7).split("?")[0]), ...(text.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi) || [])])];
  const host = (() => { try { return new URL(finalUrl).hostname; } catch { return ""; } })();
  return {
    title, siteName, jsonLdName, address, city, state, platform, socials: socials.slice(0, 6),
    copyrightYear: years.length ? Math.max(...years) : null, parked: PARKED.test(text.slice(0, 20000)) || (text.length < 400 && /sale|domain|parked/i.test(text)),
    emails: companyInboxes(emails, host), text: text.slice(0, 60000), host,
  };
}

// ── Free public data ──────────────────────────────────────────────────────────

const FREE_MAIL = /^(gmail|yahoo|hotmail|outlook|aol|icloud|me|live|msn|comcast|att|bellsouth|verizon|protonmail|proton|gmx|mail|ymail|zoho|yandex)\./i;
export const domainOf = (s: string | null | undefined): string | null => {
  const t = String(s ?? "").trim().toLowerCase();
  if (!t) return null;
  if (t.includes("@")) return t.split("@")[1] || null;
  try { return new URL(/^https?:\/\//.test(t) ? t : `https://${t}`).hostname.replace(/^www\./, ""); } catch { return null; }
};

type Json = (url: string) => Promise<any>;
const getJson: Json = async (url) => {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 10000);
  try { const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: ctl.signal, cache: "no-store" }); return r.ok ? await r.json() : r.status === 404 ? {} : null; }
  catch { return null; } finally { clearTimeout(t); }
};

/** FDA recalls naming this firm (food covers supplements; drug covers OTC). Matched on the core name, so "Garden of Life LLC" matches "Garden Of Life Llc". */
export async function fdaRecalls(name: string, j: Json = getJson) {
  const q = coreName(name).split(" ").filter(Boolean).join("+");
  const searchUrl = `https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts`;
  if (q.length < 3) return { total: 0, recalls: [], searchUrl };
  const out: Verification["fda"]["recalls"] = [];
  let total = 0;
  for (const kind of ["food", "drug"]) {
    const d = await j(`https://api.fda.gov/${kind}/enforcement.json?search=recalling_firm:%22${encodeURIComponent(q).replace(/%2B/g, "+")}%22&limit=5&sort=recall_initiation_date:desc`);
    for (const r of d?.results || []) {
      if (squash(r.recalling_firm) !== squash(name)) continue; // "Acme Nutrition, LLC" yes; "Acme Nutrition Partners of Ohio" no
      total++;
      const dt = String(r.recall_initiation_date || "");
      out.push({ date: dt.length === 8 ? `${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6)}` : dt, classification: String(r.classification || ""), reason: String(r.reason_for_recall || "").slice(0, 200), product: String(r.product_description || "").slice(0, 160), status: String(r.status || ""), number: String(r.recall_number || ""), url: `https://api.fda.gov/${kind}/enforcement.json?search=recall_number:%22${r.recall_number}%22` });
    }
  }
  return { total, recalls: out.slice(0, 6), searchUrl };
}

/** Supplement labels on file under this brand (NIH Dietary Supplement Label Database). */
export async function dsldCount(name: string, j: Json = getJson): Promise<{ total: number; url: string } | null> {
  const b = name.replace(/,?\s*\b(inc|llc|corp|co|ltd)\b\.?$/i, "").trim();
  if (b.length < 3) return null;
  const d = await j(`https://api.ods.od.nih.gov/dsld/v9/brand-products?q=${encodeURIComponent(b)}&size=25`);
  if (!d) return null;
  const hits = (d.hits || []).filter((h: any) => squash(h?._source?.brandName || "") === squash(b));
  if (!hits.length) return { total: 0, url: `https://dsld.od.nih.gov/search/${encodeURIComponent(b)}` };
  const all = Number(d.total?.value || hits.length);
  return { total: hits.length === (d.hits || []).length ? all : hits.length, url: `https://dsld.od.nih.gov/search/${encodeURIComponent(b)}` };
}

export const sunbizUrl = (name: string) => `https://search.sunbiz.org/Inquiry/CorporationSearch/SearchResults?inquiryType=EntityName&searchNameOrder=${encodeURIComponent(name.toUpperCase().replace(/[^A-Z0-9]/g, ""))}&searchTerm=${encodeURIComponent(name)}`;

// ── The whole check ───────────────────────────────────────────────────────────

export type LeadIn = { companyName: string; website?: string | null; city?: string | null; state?: string | null; contactEmail?: string | null; endMarket?: string | null };

export async function verifyLead(lead: LeadIn, deps: { fetchPage?: Fetcher; json?: Json; now?: Date } = {}): Promise<Verification> {
  const fetchPage = deps.fetchPage || safeFetch, json = deps.json || getJson, now = (deps.now || new Date()).toISOString();
  const sources: Source[] = [], notes: string[] = [], proposals: Verification["proposals"] = [];
  const emailDom = domainOf(lead.contactEmail);
  const companyMail = emailDom && !FREE_MAIL.test(emailDom) ? emailDom : null;

  // Website: the lead's own, else the contact's company email domain, else the company name as a .com.
  const tries: { url: string; by: "lead" | "email" | "name" }[] = [];
  const own = domainOf(lead.website);
  if (own) {
    tries.push({ url: /^https?:\/\//i.test(String(lead.website).trim()) ? String(lead.website).trim() : `https://${own}`, by: "lead" });
    // If the lead's website is dead, the contact's company email domain may be the real one.
    if (companyMail && companyMail !== own && !own.endsWith(`.${companyMail}`)) tries.push({ url: `https://${companyMail}`, by: "email" });
  } else {
    if (companyMail) tries.push({ url: `https://${companyMail}`, by: "email" });
    const guess = squash(lead.companyName);
    if (guess.length >= 4 && `${guess}.com` !== companyMail) tries.push({ url: `https://${guess}.com`, by: "name" });
  }
  let site: Verification["website"] = null, siteCheck: Check = "not_checked", nameCheck: Check = "not_checked", leadSiteDead = false;
  for (const t of tries) {
    let p = await fetchPage(t.url);
    if (p.status === 0 && t.url.startsWith("https://") && !/private/.test(p.error || "")) { const p2 = await fetchPage(t.url.replace("https://", "http://")); if (p2.status) p = p2; }
    if (!p.status || p.status >= 400) {
      if (t.by === "lead") { leadSiteDead = true; site = { url: t.url, finalUrl: p.finalUrl, status: p.status, https: false, parked: false, title: null, siteName: null, platform: null, copyrightYear: null, address: null, city: null, state: null, socials: [], emails: [], foundBy: "lead" }; siteCheck = "fail"; notes.push(`Website ${own} ${p.error ? `didn't load (${p.error})` : `answered ${p.status}`}.`); }
      continue;
    }
    const r = readPage(p.html, p.finalUrl);
    // A name-guessed domain matches the name by construction, so it has to earn the match from the page itself.
    const nm = nameOnSite(lead.companyName, { title: r.title, siteName: r.siteName, jsonLdName: r.jsonLdName, domain: t.by === "name" ? "" : r.host, text: r.text });
    // A guessed address only counts when the site is clearly this company.
    if (t.by === "name" && (nm !== "pass" || r.parked)) continue;
    if (own && t.by === "email") {
      if (nm !== "pass" || r.parked) continue;
      notes.push(`The website on the lead doesn't work, but ${r.host.replace(/^www\./, "")} (the contact's email domain) does and carries the company name. The lead's website may be wrong.`);
    }
    site = { url: t.url, finalUrl: p.finalUrl, status: p.status, https: p.finalUrl.startsWith("https://"), parked: r.parked, title: r.title, siteName: r.siteName || r.jsonLdName, platform: r.platform, copyrightYear: r.copyrightYear, address: r.address, city: r.city, state: r.state, socials: r.socials, emails: r.emails, foundBy: t.by };
    sources.push({ url: p.finalUrl, type: "website", title: r.title || r.host, retrievedAt: now });
    siteCheck = r.parked ? "fail" : site.https ? "pass" : "weak";
    nameCheck = r.parked ? "fail" : nm;
    if (r.parked) notes.push("The domain looks parked or for sale.");
    if (t.by !== "lead" && !own && !r.parked) proposals.push({ field: "website", value: `https://${r.host.replace(/^www\./, "")}`, source: p.finalUrl });
    if (r.copyrightYear && r.copyrightYear < new Date(now).getFullYear() - 2) notes.push(`Site copyright says ${r.copyrightYear}: may not be kept up.`);
    break;
  }
  if (!site && !own) notes.push(companyMail ? `No website on the lead, and ${companyMail} didn't check out.` : "No website on the lead and none found from the name.");

  // Email domain against the website.
  let emailCheck: Check = "not_checked";
  if (companyMail && site && !site.parked && site.status > 0 && site.status < 400) {
    const sd = domainOf(site.finalUrl) || "";
    emailCheck = sd === companyMail || sd.endsWith(`.${companyMail}`) || companyMail.endsWith(`.${sd}`) ? "pass" : "conflict";
    if (emailCheck === "conflict") notes.push(`Contact email is @${companyMail} but the website is ${sd}.`);
  }

  // City / state against what the site publishes.
  let addrCheck: Check = "not_checked";
  const ls = stateCode(lead.state);
  if (site?.state) {
    addrCheck = !ls ? "not_checked" : ls === site.state ? (!lead.city || !site.city || coreName(lead.city) === coreName(site.city) ? "pass" : "weak") : "weak";
    // A different state is common (HQ vs. a plant), so it is a "partly" with a note, not a conflict.
    if (ls && ls !== site.state) notes.push(`Lead says ${ls}; the website lists ${site.address} (could be the HQ vs. a plant).`);
    if (!lead.city && site.city) proposals.push({ field: "city", value: site.city, source: site.finalUrl });
    if (!ls && site.state) proposals.push({ field: "state", value: site.state, source: site.finalUrl });
  }

  // FDA + supplement labels (free government APIs).
  const fda = await fdaRecalls(lead.companyName, json);
  for (const r of fda.recalls) sources.push({ url: r.url, type: "api", title: `openFDA recall ${r.number}`, retrievedAt: now });
  const dsld = await dsldCount(lead.companyName, json);
  if (dsld && dsld.total) sources.push({ url: dsld.url, type: "api", title: `NIH supplement labels: ${dsld.total}`, retrievedAt: now });

  // Registry: a link only (Sunbiz blocks automated lookups).
  const regState = ls || site?.state || "";
  const registry = regState === "FL" || !regState
    ? { state: "FL", searchUrl: sunbizUrl(lead.companyName), note: "Open Sunbiz to confirm it's active and see the officers." }
    : { state: regState, searchUrl: null, note: `Registered outside Florida (${regState}); check that state's business search.` };

  const checks = { website: siteCheck, nameMatch: nameCheck, emailDomain: emailCheck, address: addrCheck, registry: "not_checked" as Check };
  const verdict: Verdict = !site ? (own ? "dead_website" : "could_not_verify")
    : leadSiteDead && site.foundBy === "email" ? "needs_review"
    : siteCheck === "fail" ? "dead_website"
    : emailCheck === "conflict" || nameCheck === "fail" ? "needs_review"
    : siteCheck === "pass" && nameCheck === "pass" && addrCheck !== "weak" ? "verified" : "partially_verified";

  return scrub({ verdict, checkedAt: now, checks, website: site, proposals, fda, dsld, registry, notes, sources });
}
