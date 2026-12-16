// C&D Industries rules (Benjy 12/11/26), shared by the page and the server.
// Martin's cost + 30% (20% until 12/11/26). Only owners (Benjy, Nitay) change the markup, sell under the minimum,
// or let a customer pay less than 100% up front. Commission is 5% of the sale.

export const CDI_MARKUP = 30;
export const CDI_MIN_SALE = 1000;
export const CDI_COMMISSION_PCT = 5;
export const CDI_EXPIRE_DAYS = 30;
/** The only people who see the module. */
export const CDI_PEOPLE = ["bwaxman@cndprinting.com", "nlaor@cndprinting.com", "awaxman@cndprinting.com", "sjacoby@cndprinting.com"];
type Who = { email?: string | null; role?: string | null } | null | undefined;
export const cdiAccess = (s: Who) => !!s && CDI_PEOPLE.includes(String(s.email || "").toLowerCase());
export const cdiOwner = (s: Who) => cdiAccess(s) && s!.role === "OWNER";

export type Run = "plain" | "printed";
export type Prices = Partial<Record<Run, Record<string, number>>>;
export type CdiItemT = { id: string; sku: string; sector: string; line: string; name: string; spec: string; sort: number; prices: Prices; ready: boolean; issue: string | null; note: string | null };
export type CdiLine = { sku: string; name: string; spec: string; run: Run; qty: number; cost: number; unit: number; amount: number };

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const r5 = (n: number) => Math.round((n + Number.EPSILON) * 1e5) / 1e5;
export const RUN_LABEL: Record<Run, string> = { plain: "Plain", printed: "Printed" };

/** The quantities Martin priced, low to high. */
export const tiersOf = (p: Prices, run: Run) => Object.entries(p?.[run] || {}).map(([q, c]) => ({ qty: Number(q), cost: Number(c) })).filter((t) => t.qty > 0 && t.cost > 0).sort((a, b) => a.qty - b.qty);
export const runsOf = (p: Prices): Run[] => (["plain", "printed"] as Run[]).filter((r) => tiersOf(p, r).length);
export const sellPrice = (cost: number, pct: number) => r5(cost * (1 + pct / 100));

/** Martin's sheet says 100,000 minimum for paper cups but prices them from 5,000. Benjy 12/16/26: block
 *  anything under 100,000 until Martin confirms. Then change or remove the entry here. */
const HOLDS = [{ sku: /^PC-/, min: 100000, what: "paper cups" }];
export const holdFor = (sku: string) => HOLDS.find((h) => h.sku.test(sku)) || null;
export const holdText = (h: { min: number; what: string }) => `${h.min.toLocaleString("en-US")} minimum for ${h.what} until Martin confirms`;

/** Prices one line. Below the smallest quantity Martin priced, there is no price. */
export function priceLine(item: Pick<CdiItemT, "sku" | "name" | "spec" | "prices">, run: Run, qty: number, pct: number): CdiLine | { error: string } {
  const tiers = tiersOf(item.prices, run);
  if (!tiers.length) return { error: `${item.sku} has no ${RUN_LABEL[run].toLowerCase()} price` };
  if (!(Number.isInteger(qty) && qty > 0)) return { error: `${item.sku}: type a quantity` };
  const hold = holdFor(item.sku);
  if (hold && qty < hold.min) return { error: `${item.sku}: ${holdText(hold)}` };
  if (qty < tiers[0].qty) return { error: `${item.sku}: the smallest quantity we have a price for is ${tiers[0].qty.toLocaleString("en-US")}` };
  const t = [...tiers].reverse().find((x) => x.qty <= qty)!;
  const unit = sellPrice(t.cost, pct);
  return { sku: item.sku, name: item.name, spec: item.spec, run, qty, cost: t.cost, unit, amount: r2(unit * qty) };
}

export const totals = (lines: CdiLine[]) => ({ subtotal: r2(lines.reduce((s, l) => s + l.amount, 0)), cost: r2(lines.reduce((s, l) => s + l.cost * l.qty, 0)) });
/** Florida rule: 7% to $5,000, 6% above. Delivery isn't taxed. Same rule as lib/ar (server only). */
export const flTax = (subtotal: number, exempt: boolean) => (exempt ? 0 : r2(subtotal * 0.06 + Math.min(subtotal, 5000) * 0.01));

export const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n || 0);
/** $0.03108, $0.15, $1.2544 */
export const unitMoney = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 5 }).format(n || 0);
export const lineText = (l: CdiLine) => `${l.name}${l.spec ? `, ${l.spec}` : ""}, ${RUN_LABEL[l.run].toLowerCase()} (${l.sku}), ${unitMoney(l.unit)} each`;

export const CDI_STATUS: Record<string, string> = { draft: "Draft", sent: "Sent", lost: "Lost", won: "Waiting for payment", ordered: "Ordered from Martin", transit: "On the water", shipped: "Shipped" };
export const IS_ESTIMATE = ["draft", "sent", "lost"];
