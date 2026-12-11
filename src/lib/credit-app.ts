// Online credit application (Benjy 12/11/26). Shared by the customer form, the API and the
// staff view. Field list mirrors Denise's paper form, page by page.

/** Who can send credit apps and see what comes back: owners and accounting (Benjy, Nitay, Denise, Jennifer). */
export const CREDIT_ROLES = ["OWNER", "ACCOUNTING"];
export const canCredit = (role?: string | null) => CREDIT_ROLES.includes(String(role || ""));
export const CREDIT_EXPIRE_DAYS = 30;

/** Fields that are encrypted at rest and shown masked: SSNs, bank/loan account numbers, the tax ID. */
export const SECRET_KEYS = ["ssn", "account", "taxId"];

export const FORMS: [string, string][] = [["proprietorship", "Proprietorship"], ["partnership", "Partnership"], ["corporation", "Corporation"], ["llc", "Limited Liability Co."], ["owned", "Owned by"], ["other", "Other"]];
export const RELATIONS: [string, string][] = [["parent", "Parent Co."], ["subsidiary", "Subsidiary"], ["other", "Other"]];
export const ACCOUNT_TYPES: [string, string][] = [["checking", "Checking account"], ["savings", "Savings account"], ["loan", "Loan"]];
export const FILE_KINDS: [string, string][] = [["tax_card", "Sales tax exemption card"], ["financials", "Current financial statement"], ["tax_return", "Last year's tax return"]];
export const FILE_MAX = 4 * 1024 * 1024;
export const FILE_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/heic", "image/webp"];

export interface Addr { address: string; city: string; state: string; zip: string }
export interface Principal { name: string; title: string; ssn: string; address: string; phone: string }
export interface Affiliate extends Addr { name: string; relation: string; explain: string }
export interface TradeRef { name: string; address: string; phone: string; highCredit: string }
export interface BankRef { name: string; address: string; contact: string; phone: string; account: string }
export interface Owner extends Addr { name: string; ssn: string; phone: string; spouse: string; percent: string }
export interface ReleaseAcct { type: string; account: string; contact: string }
export interface Guarantor extends Addr { name: string; ssn: string; phone: string; agreed: boolean }

export interface CreditAnswers {
  company: Addr & { name: string; phone: string; billAddress: string; billCity: string; billState: string; billZip: string; fax: string; nature: string; started: string; taxId: string; form: string; formOwnedBy: string; formOther: string; taxExempt: string };
  affiliates: Affiliate[];
  principals: Principal[];
  trade: TradeRef[];
  banks: BankRef[];
  owners: Owner[];
  prior: { name: string; address: string; kind: string };
  family: { answer: string; name: string; bizName: string } & Addr & { bizAddress: string; bizCity: string; bizState: string; bizZip: string };
  signor: Addr & { name: string; phone: string; ssn: string; relationship: string };
  release: { phone: string; bankName: string; bankAddress: string; accounts: ReleaseAcct[]; agreed: boolean };
  sign: { name: string; title: string; agreed: boolean };
  guarantors: Guarantor[];
}

const addr = (): Addr => ({ address: "", city: "", state: "", zip: "" });
export const blankPrincipal = (): Principal => ({ name: "", title: "", ssn: "", address: "", phone: "" });
export const blankAffiliate = (): Affiliate => ({ name: "", ...addr(), relation: "", explain: "" });
export const blankTrade = (): TradeRef => ({ name: "", address: "", phone: "", highCredit: "" });
export const blankBank = (): BankRef => ({ name: "", address: "", contact: "", phone: "", account: "" });
export const blankOwner = (): Owner => ({ name: "", ...addr(), ssn: "", phone: "", spouse: "", percent: "" });
export const blankRelease = (): ReleaseAcct => ({ type: "", account: "", contact: "" });
export const blankGuarantor = (): Guarantor => ({ name: "", ...addr(), ssn: "", phone: "", agreed: false });

export function blankAnswers(customerName = "", phone = ""): CreditAnswers {
  return {
    company: { name: customerName, phone, ...addr(), billAddress: "", billCity: "", billState: "", billZip: "", fax: "", nature: "", started: "", taxId: "", form: "", formOwnedBy: "", formOther: "", taxExempt: "" },
    affiliates: [],
    principals: [blankPrincipal()],
    trade: [blankTrade(), blankTrade(), blankTrade(), blankTrade()],
    banks: [blankBank(), blankBank()],
    owners: [blankOwner()],
    prior: { name: "", address: "", kind: "" },
    family: { answer: "", name: "", ...addr(), bizName: "", bizAddress: "", bizCity: "", bizState: "", bizZip: "" },
    signor: { name: "", ...addr(), phone: "", ssn: "", relationship: "" },
    release: { phone: "", bankName: "", bankAddress: "", accounts: [blankRelease()], agreed: false },
    sign: { name: "", title: "", agreed: false },
    guarantors: [blankGuarantor()],
  };
}

const s = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const list = <T,>(v: unknown, max: number, f: (x: any) => T): T[] => (Array.isArray(v) ? v.slice(0, max).map((x) => f(x || {})) : []);
const a = (x: any): Addr => ({ address: s(x.address), city: s(x.city, 80), state: s(x.state, 30), zip: s(x.zip, 12) });

/** Trim everything to known fields and sane lengths. Anything else the browser sends is dropped. */
export function cleanAnswers(v: any): CreditAnswers {
  const c = v?.company || {};
  const f = v?.family || {}, g = v?.signor || {}, r = v?.release || {}, sg = v?.sign || {}, p = v?.prior || {};
  return {
    company: { name: s(c.name), phone: s(c.phone, 40), ...a(c), billAddress: s(c.billAddress), billCity: s(c.billCity, 80), billState: s(c.billState, 30), billZip: s(c.billZip, 12), fax: s(c.fax, 40), nature: s(c.nature), started: s(c.started, 40), taxId: s(c.taxId, 20), form: s(c.form, 20), formOwnedBy: s(c.formOwnedBy), formOther: s(c.formOther), taxExempt: s(c.taxExempt, 40) },
    affiliates: list(v?.affiliates, 5, (x) => ({ name: s(x.name), ...a(x), relation: s(x.relation, 20), explain: s(x.explain) })),
    principals: list(v?.principals, 6, (x) => ({ name: s(x.name), title: s(x.title, 80), ssn: s(x.ssn, 20), address: s(x.address, 300), phone: s(x.phone, 40) })),
    trade: list(v?.trade, 8, (x) => ({ name: s(x.name), address: s(x.address, 300), phone: s(x.phone, 40), highCredit: s(x.highCredit, 30) })),
    banks: list(v?.banks, 6, (x) => ({ name: s(x.name), address: s(x.address, 300), contact: s(x.contact), phone: s(x.phone, 40), account: s(x.account, 120) })),
    owners: list(v?.owners, 6, (x) => ({ name: s(x.name), ...a(x), ssn: s(x.ssn, 20), phone: s(x.phone, 40), spouse: s(x.spouse), percent: s(x.percent, 10) })),
    prior: { name: s(p.name), address: s(p.address, 300), kind: s(p.kind, 20) },
    family: { answer: s(f.answer, 5), name: s(f.name), ...a(f), bizName: s(f.bizName), bizAddress: s(f.bizAddress), bizCity: s(f.bizCity, 80), bizState: s(f.bizState, 30), bizZip: s(f.bizZip, 12) },
    signor: { name: s(g.name), ...a(g), phone: s(g.phone, 40), ssn: s(g.ssn, 20), relationship: s(g.relationship, 80) },
    release: { phone: s(r.phone, 40), bankName: s(r.bankName), bankAddress: s(r.bankAddress, 300), accounts: list(r.accounts, 4, (x) => ({ type: s(x.type, 20), account: s(x.account, 60), contact: s(x.contact) })), agreed: r.agreed === true },
    sign: { name: s(sg.name), title: s(sg.title, 80), agreed: sg.agreed === true },
    guarantors: list(v?.guarantors, 3, (x) => ({ name: s(x.name), ...a(x), ssn: s(x.ssn, 20), phone: s(x.phone, 40), agreed: x.agreed === true })),
  };
}

/** Blank rows are dropped before saving so the record only holds what they filled in. */
export function dropBlankRows(x: CreditAnswers): CreditAnswers {
  const has = (o: any) => Object.entries(o).some(([k, v]) => k !== "agreed" && typeof v === "string" && v.trim());
  return { ...x, affiliates: x.affiliates.filter(has), principals: x.principals.filter(has), trade: x.trade.filter(has), banks: x.banks.filter(has), owners: x.owners.filter(has), release: { ...x.release, accounts: x.release.accounts.filter(has) }, guarantors: x.guarantors.filter(has) };
}

/**
 * What must be filled in before they can sign. The paper says "must be completed in full";
 * online we hold the line on what Denise needs to decide, and let the rest be optional.
 * Returns [field id, message] pairs; empty = good to go.
 */
export function missing(x: CreditAnswers): [string, string][] {
  const out: [string, string][] = [];
  const c = x.company;
  const need = (id: string, v: string, label: string) => { if (!v.trim()) out.push([id, `${label} is required`]); };
  need("company.name", c.name, "Account name");
  need("company.phone", c.phone, "Business phone");
  need("company.address", c.address, "Street address");
  need("company.city", c.city, "City");
  need("company.state", c.state, "State");
  need("company.zip", c.zip, "Zip code");
  need("company.nature", c.nature, "Nature of business");
  if (!c.form) out.push(["company.form", "Pick the form of business"]);
  if (c.form === "owned" && !c.formOwnedBy.trim()) out.push(["company.formOwnedBy", "Say who owns the business"]);
  if (c.form === "other" && !c.formOther.trim()) out.push(["company.formOther", "Explain the form of business"]);
  if (![9].includes(digits(c.taxId).length)) out.push(["company.taxId", "Federal Tax ID (or Social Security #) should be 9 digits"]);
  if (!x.principals.some((p) => p.name.trim() && p.title.trim())) out.push(["principals", "List at least one principal, officer or partner with a title"]);
  x.principals.forEach((p, i) => { if (p.ssn && digits(p.ssn).length !== 9) out.push([`principals.${i}.ssn`, `Principal ${i + 1}: Social Security # should be 9 digits`]); });
  if (x.trade.filter((t) => t.name.trim() && t.phone.trim()).length < 2) out.push(["trade", "List at least two trade references with a phone number"]);
  if (!x.banks.some((b) => b.name.trim() && b.phone.trim())) out.push(["banks", "List at least one bank with a phone number"]);
  x.owners.forEach((o, i) => { if (o.ssn && digits(o.ssn).length !== 9) out.push([`owners.${i}.ssn`, `Owner ${i + 1}: Social Security # should be 9 digits`]); });
  if (x.signor.ssn && digits(x.signor.ssn).length !== 9) out.push(["signor.ssn", "Signer: Social Security # should be 9 digits"]);
  if (!x.release.bankName.trim()) out.push(["release.bankName", "Name of financial institution (authorization) is required"]);
  if (!x.release.agreed) out.push(["release.agreed", "Check the box to authorize the release of credit experience"]);
  const gs = x.guarantors.filter((g) => g.name.trim());
  if (!gs.length) out.push(["guarantors", "At least one personal guarantor is required"]);
  x.guarantors.forEach((g, i) => {
    if (!g.name.trim()) return;
    if (!g.address.trim() || !g.city.trim() || !g.state.trim() || !g.zip.trim()) out.push([`guarantors.${i}.address`, `Guarantor ${i + 1}: full home address is required`]);
    if (digits(g.ssn).length !== 9) out.push([`guarantors.${i}.ssn`, `Guarantor ${i + 1}: Social Security # should be 9 digits`]);
    if (!g.phone.trim()) out.push([`guarantors.${i}.phone`, `Guarantor ${i + 1}: telephone is required`]);
    if (!g.agreed) out.push([`guarantors.${i}.agreed`, `Guarantor ${i + 1}: check the box to sign the guaranty`]);
  });
  need("sign.name", x.sign.name, "Your name (signature)");
  need("sign.title", x.sign.title, "Your title");
  if (!x.sign.agreed) out.push(["sign.agreed", "Check the box to agree to the Terms of Credit and sign"]);
  return out;
}

/** "123-45-6789" -> "***-**-6789"; account numbers keep their last 4. */
export function mask(key: string, v: string): string {
  const d = v.replace(/\s/g, "");
  if (!d) return "";
  // Account fields mix numbers and words ("000123456789 / $50,000 line"): hide every run of 5+
  // digits (dashes and spaces count as part of the run) down to its last 4, keep the rest.
  if (key === "account") return v.trim().replace(/\d(?:[\d -]*\d)?/g, (m) => { const n = digits(m); return n.length >= 5 ? `****${n.slice(-4)}` : m; });
  const n = digits(d);
  return n.length >= 4 ? (key === "taxId" ? `**-***${n.slice(-4)}` : `***-**-${n.slice(-4)}`) : "****";
}

/** 9 digits typed any way -> 123-45-6789 (SSN) or 12-3456789 (tax ID). Anything else stays as typed. */
function tidy(key: string, v: string) {
  const n = digits(v);
  if (n.length !== 9) return v.trim();
  if (key === "ssn") return `${n.slice(0, 3)}-${n.slice(3, 5)}-${n.slice(5)}`;
  if (key === "taxId" && !/^\d{3}-\d{2}-\d{4}$/.test(v.trim())) return `${n.slice(0, 2)}-${n.slice(2)}`;
  return v.trim();
}

/** Pull every secret field out of the answers: returns masked answers + { "path": value }. */
export function splitSecrets(x: CreditAnswers): { masked: CreditAnswers; secrets: Record<string, string> } {
  const secrets: Record<string, string> = {};
  const walk = (o: any, path: string): any => {
    if (Array.isArray(o)) return o.map((v, i) => walk(v, `${path}.${i}`));
    if (o && typeof o === "object") return Object.fromEntries(Object.entries(o).map(([k, v]) => {
      const p = path ? `${path}.${k}` : k;
      if (SECRET_KEYS.includes(k) && typeof v === "string" && v.trim()) { const val = tidy(k, v); secrets[p] = val; return [k, mask(k, val)]; }
      return [k, walk(v, p)];
    }));
    return o;
  };
  return { masked: walk(x, ""), secrets };
}

/** Put the real values back (for "Show full numbers"). */
export function mergeSecrets(masked: any, secrets: Record<string, string>): any {
  const out = JSON.parse(JSON.stringify(masked));
  for (const [p, v] of Object.entries(secrets)) {
    const keys = p.split(".");
    let o = out;
    for (const k of keys.slice(0, -1)) { if (o == null) break; o = o[k]; }
    if (o != null) o[keys[keys.length - 1]] = v;
  }
  return out;
}

export const formLabel = (k: string) => FORMS.find(([v]) => v === k)?.[1] || k;
export const label = (pairs: [string, string][], k: string) => pairs.find(([v]) => v === k)?.[1] || k;
