// LAPTOP ONLY. Sales review hold (4 work hours before Jessica starts), on the laptop database, with
// Microsoft email and Claude replaced by stand-ins in this script. Nothing leaves the laptop.
//   npx tsx scripts/sales-hold-local-test.ts
import fs from "fs";
import assert from "node:assert";
const env = Object.fromEntries(fs.readFileSync("C:/dev/cd-packaging/.env.development.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l)).map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, "")]; }));
if (!/localhost|127\.0\.0\.1/.test(env.DATABASE_URL || "")) { console.error("REFUSING: the database is not on this laptop."); process.exit(1); }
Object.assign(process.env, env, { AGENT_ENABLED: "true", AGENT_WEEKEND_SENDS: "true", AZURE_TENANT_ID: "x", AZURE_CLIENT_ID: "x", AZURE_CLIENT_SECRET: "x", ANTHROPIC_API_KEY: "x", AGENT_TEST_TO: "" });

type Mail = { to: string; cc: string; subject: string; html: string };
const sent: Mail[] = []; let inbox: any[] = []; let read: any = null; let claudeDown = false; let lastAsk = ""; const drafts: Record<string, any> = {}; const forwards: any[] = [];
const json = (o: any, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });
const rec = (m: any): Mail => ({ to: (m.toRecipients || []).map((r: any) => r.emailAddress.address).join(","), cc: (m.ccRecipients || []).map((r: any) => r.emailAddress.address).join(","), subject: m.subject, html: m.body?.content || "" });
let n = 0;
globalThis.fetch = (async (u: any, init: any = {}) => {
  const url = String(u?.url || u); let body: any = {}; try { body = JSON.parse(String(init.body || "{}")); } catch { /* */ }
  if (url.includes("api.anthropic.com")) {
    if (claudeDown) return json({ type: "error", error: { type: "invalid_request_error", message: "credit balance too low" } }, 400);
    if (body.tools) lastAsk = JSON.stringify(body.messages);
    if (body.tools) return json({ id: "m", type: "message", role: "assistant", model: body.model, stop_reason: "tool_use", usage: {}, content: [{ type: "tool_use", id: "t", name: body.tools[0].name, input: read }] });
    return json({ id: "m", type: "message", role: "assistant", model: body.model, stop_reason: "end_turn", usage: {}, content: [{ type: "text", text: '{"quotable":true,"reason":"","brief":"Merged brief"}' }] });
  }
  if (!url.includes("graph.microsoft.com")) throw new Error("blocked: " + url);
  const p = decodeURIComponent(new URL(url).pathname);
  if (/\/mailFolders\/Inbox\/messages$/i.test(p)) return json({ value: inbox });
  if (/\/sendMail$/.test(p)) { sent.push(rec(body.message)); return new Response(null, { status: 202 }); }
  if (/\/forward$/.test(p)) { forwards.push(body); return new Response(null, { status: 202 }); }
  if (/\/send$/.test(p)) { const id = p.split("/").slice(-2)[0]; if (drafts[id]) sent.push(rec(drafts[id])); return new Response(null, { status: 202 }); }
  if (init.method === "POST" && /\/messages$/.test(p)) { const id = "d" + ++n; drafts[id] = body; return json({ id, conversationId: "conv" + id }, 201); }
  if (init.method === "PATCH") return json({});
  const hit = inbox.find((m) => p.endsWith("/messages/" + m.id)); if (hit) return json({ uniqueBody: { content: hit._body } });
  if (/\/messages$/.test(p)) return json({ value: [] });
  return json({ value: [] });
}) as any;

async function main() {
  const req = (await import("module")).createRequire(process.cwd() + "/package.json");
  for (const mod of [req("@microsoft/microsoft-graph-client"), await import("@microsoft/microsoft-graph-client")] as any[]) {
    const real = mod.Client.initWithMiddleware;
    mod.Client.initWithMiddleware = (o: any) => real.call(mod.Client, { ...o, authProvider: { getAccessToken: async () => "x" } });
  }
  const prisma = (await import("../src/lib/prisma")).default as any;
  const hold = await import("../src/lib/agent/sales-hold");
  const { pollAgentInbox } = await import("../src/lib/agent/inbox");
  const route = await import("../src/app/api/agent/hold/route");
  const clean = () => prisma.lead.deleteMany({ where: { companyName: { startsWith: "ZZ Hold" } } });
  await clean();
  const get = (id: string) => prisma.lead.findUnique({ where: { id } });
  const make = (name: string, x: any = {}) => prisma.lead.create({ data: { companyName: name, contactName: "Dana Ortiz", contactEmail: `${name.replace(/\W/g, "").toLowerCase()}@example.com`, productCategory: "Folding Carton", source: "inbound", pipelineStage: "LEAD", ownerName: "Jessica", commentary: "5,000 tuck end cartons 2x2x6, 4 color", stage: "New", ...x } });
  const take = () => sent.splice(0);
  const step = (s: string) => console.log("ok  " + s);
  const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
  const et = (s: string) => new Date(s); // ISO with offset
  const iso = (d: Date) => d.toISOString();
  const page = async (l: any, form?: Record<string, string>) => {
    if (!form) return (await route.GET(new Request(`http://x/api/agent/hold?id=${l.id}&token=${l.agentToken}`) as any)).text();
    const fd = new FormData(); fd.set("id", l.id); fd.set("token", l.agentToken); for (const [k, v] of Object.entries(form)) fd.set(k, v);
    return (await route.POST(new Request("http://x/api/agent/hold", { method: "POST", body: fd }) as any)).text();
  };

  // 1. Work-hour clock, Mon-Fri 8-5 Eastern
  assert.equal(iso(hold.addWorkHours(et("2026-12-11T16:00:00-05:00"))), iso(et("2026-12-14T11:00:00-05:00"))); // Fri 4 PM -> Mon 11 AM
  assert.equal(iso(hold.addWorkHours(et("2026-12-14T10:00:00-05:00"))), iso(et("2026-12-14T14:00:00-05:00"))); // Mon 10 AM -> 2 PM
  assert.equal(iso(hold.addWorkHours(et("2026-12-12T12:00:00-05:00"))), iso(et("2026-12-14T12:00:00-05:00"))); // Sat noon -> Mon noon
  assert.equal(iso(hold.addWorkHours(et("2026-12-15T19:30:00-05:00"))), iso(et("2026-12-16T12:00:00-05:00"))); // Tue 7:30 PM -> Wed noon
  assert.equal(iso(hold.addWorkHours(et("2026-12-16T06:00:00-05:00"))), iso(et("2026-12-16T12:00:00-05:00"))); // Wed 6 AM -> noon
  assert.equal(iso(hold.addWorkHours(et("2026-07-14T15:00:00-04:00"))), iso(et("2026-07-15T10:00:00-04:00"))); // summer time: Tue 3 PM -> Wed 10 AM
  step("4 work hours, Mon-Fri 8-5 ET (Fri 4 PM -> Mon 11 AM)");

  // 2. Hold starts: receipt to the customer (team copied), nothing to Mary/Nitay
  let l = await make("ZZ Hold Carton");
  const plan = { productName: "Folding carton", blockers: [], artworkMissing: false };
  let h = await hold.startSalesHold(prisma, l, plan);
  let m = take(); l = await get(l.id);
  assert.equal(m.length, 1); assert.equal(m[0].to, l.contactEmail);
  for (const cc of ["bwaxman", "awaxman", "sjacoby", "nlaor"]) assert(m[0].cc.includes(cc), "cc " + cc);
  const t = text(m[0].html);
  assert(/Hi Dana/.test(t) && /received your request for folding carton/.test(t) && /in touch shortly/.test(t), t);
  assert(!/January|quote is|price|AI|agent/i.test(t.replace(/C&D Printing.*$/, "")), t);
  assert.equal(l.agentStatus, "sales_hold"); assert.equal(l.stage, "Sales review"); assert(l.agentToken); assert.equal(+l.agentNextAt, +h.until);
  fs.writeFileSync("hold-receipt.tmp.html", m[0].html);
  step("receipt email to the customer, team copied, lead on hold");

  // 3. Pouch lead: receipt carries the Jan 15 note
  let p = await make("ZZ Hold Pouch", { productCategory: "Flexible Packaging" });
  await hold.startSalesHold(prisma, p, { productName: "stand-up pouches" });
  m = take(); assert.equal(m.length, 1); assert(/January 15/.test(text(m[0].html)) && /HP Indigo/.test(text(m[0].html))); p = await get(p.id); assert.equal(p.agentStatus, "sales_hold");
  step("pouch receipt has the Jan 15 note, pouch lead held too");

  // 4. Not due yet: the cron leaves it alone
  assert.equal(await hold.releaseDueHolds(prisma), 0); assert.equal(take().length, 0);
  step("before the 4 hours are up, nothing happens");

  // 5. Take-it page: GET only shows buttons, changes nothing
  let html = await page(l);
  for (const who of ["Albert takes it", "Simon takes it", "Benjy takes it", "Nitay takes it", "Let Jessica start now"]) assert(html.includes(who), who);
  assert.equal((await get(l.id)).agentStatus, "sales_hold");
  assert(/not valid/.test(await (await route.GET(new Request(`http://x/api/agent/hold?id=${l.id}&token=wrong`) as any)).text()));
  step("link shows Albert/Simon/Benjy/Nitay + start now; opening it changes nothing; bad token refused");

  // 6. Albert takes it: his, Jessica out, even after the clock runs out
  html = await page(l, { take: "albert" });
  l = await get(l.id);
  assert(/Albert has/.test(html)); assert.equal(l.ownerName, "Albert"); assert.equal(l.agentStatus, "owner_handling"); assert.equal(l.agentHold, true); assert.equal(l.salesHoldPlan, null);
  await prisma.lead.update({ where: { id: l.id }, data: { agentNextAt: new Date(Date.now() - 60000) } });
  assert.equal(await hold.releaseDueHolds(prisma), 0); assert.equal(take().length, 0);
  assert(/Already decided/.test(await page(l, { take: "shimmie" }))); assert.equal((await get(l.id)).ownerName, "Albert");
  assert(/no longer in sales review/.test(await page(l)));
  step("Albert takes it: owner Albert, Jessica never starts, second click says already decided");

  // 7. Simon's button sets the Leads tab owner name the tab knows (Shimmie)
  let s2 = await make("ZZ Hold Simon"); await hold.startSalesHold(prisma, s2, plan); take();
  await page(await get(s2.id), { take: "shimmie" }); assert.equal((await get(s2.id)).ownerName, "Shimmie");
  step("Simon -> owner Shimmie");

  // 8. Nobody acts: time up, Jessica starts (carton -> Mary)
  let q = await make("ZZ Hold Quiet"); await hold.startSalesHold(prisma, q, plan); take();
  await prisma.lead.update({ where: { id: q.id }, data: { agentNextAt: new Date(Date.now() - 60000) } });
  assert.equal(await hold.releaseDueHolds(prisma), 1); m = take(); q = await get(q.id);
  assert(m.some((x) => x.to.includes("mbitting")), "Mary brief: " + m.map((x) => x.to + " " + x.subject).join(" | "));
  assert.equal(q.agentStatus, "awaiting_mary"); assert.equal(q.salesHoldPlan, null); assert(q.agentLog.includes("Jessica started"));
  assert.equal(await hold.releaseDueHolds(prisma), 0); assert.equal(take().length, 0);
  step("nobody takes it: Jessica starts on her own when time is up, only once");

  // 9. Start now button
  let s3 = await make("ZZ Hold Now"); await hold.startSalesHold(prisma, s3, { productName: "Folding carton", blockers: ["Exact box dimensions"] }); take();
  html = await page(await get(s3.id), { start: "1" }); m = take(); s3 = await get(s3.id);
  assert(/Jessica is starting/.test(html)); assert(m.some((x) => x.to === s3.contactEmail), "asked the customer"); assert.equal(s3.agentStatus, "awaiting_customer_info");
  step("Let Jessica start now: she asks the customer for the missing size");

  // 10. Customer replies to the receipt during the hold: noted, Jessica doesn't start blind
  let r = await make("ZZ Hold Reply"); await hold.startSalesHold(prisma, r, plan); take(); r = await get(r.id);
  inbox = [{ id: "i1", internetMessageId: "mid1", subject: "RE: " + "Your quote", from: { emailAddress: { address: r.contactEmail } }, toRecipients: [], ccRecipients: [], bodyPreview: "Also need 2,000 of a second size", _body: "Also need 2,000 of a second size", receivedDateTime: new Date(Date.now() + 1000).toISOString(), hasAttachments: false, conversationId: r.agentConvId || "cx" }];
  await pollAgentInbox(prisma); inbox = [];
  r = await get(r.id); take();
  assert(r.agentLog.includes("Customer replied during sales review"), r.agentLog); assert(r.commentary.includes("second size")); assert.equal(r.agentStatus, "sales_hold");
  await prisma.lead.update({ where: { id: r.id }, data: { agentNextAt: new Date(Date.now() - 60000) } });
  assert.equal(await hold.releaseDueHolds(prisma), 0); m = take(); r = await get(r.id);
  assert.equal(m.length, 1); assert(/Customer replied during sales review/.test(m[0].subject)); assert(!m[0].to.includes("example.com"));
  assert.equal(r.agentStatus, "sales_hold"); assert.equal(r.agentNextAt, null);
  assert.equal(await hold.releaseDueHolds(prisma), 0); assert.equal(take().length, 0);
  html = await page(r); assert(/waiting for someone to decide/.test(html));
  step("customer replied during review: owners asked once, Jessica waits for a button");

  // 11. Leads tab shows it as needing a person
  const view = await import("../src/lib/lead-view");
  assert.equal(view.leadMode({ agentStatus: "sales_hold", ownerName: "Jessica", pipelineStage: "LEAD" } as any), "needs_you");
  step("Leads tab: sales review shows as Needs you");

  // 12. Pouch lead: "Price it on FlexPack and email me" -> only that person, selling price only
  const fr = await import("../src/lib/agent/flex-review");
  const job = { product: "stand_up_pouch", quantity: 5000, skus: 1, width_in: 5, height_in: 8, gusset_in: 3, structure: "matte_barrier", zipper: "ptc", colors: "cmyk_w" };
  read = { options: [job], assumptions: ["Matte barrier film"], not_in_price: [], cannot_price_reason: "", other_items: "", size_given: true };
  const P = fr.usd(fr.priceOptions([job as any]).priced[0].price);
  let f = await make("ZZ Hold Flex", { productCategory: "Flexible Packaging", commentary: "5,000 stand-up pouches 5x8x3, matte, zipper" });
  await hold.startSalesHold(prisma, f, { productName: "stand-up pouches" }); take(); f = await get(f.id);
  html = await page(f);
  assert(html.includes("Price it on FlexPack and email me") && html.includes("Simon takes it"), "price button on pouch page");
  assert(!(await page(await get(q.id))).includes("Price it on FlexPack"), "no price button on a carton lead");
  html = await page(f, { price: "shimmie" }); m = take(); f = await get(f.id);
  assert(/Check your email, Simon/.test(html), html);
  assert.equal(m.length, 1, m.map((x) => x.to).join("|")); assert.equal(m[0].to, "sjacoby@cndprinting.com"); assert.equal(m[0].cc, "");
  const ft = text(m[0].html);
  assert(ft.includes(P) && /Simon Jacoby/.test(ft) && /Nothing was sent to the customer/.test(ft) && /January 15/.test(ft), ft);
  assert(!/our cost|margin/i.test(ft), "no cost or margin: " + ft);
  assert.equal(f.ownerName, "Shimmie"); assert.equal(f.agentStatus, "owner_handling"); assert(f.agentLog.includes("Priced on FlexPack and emailed to Shimmie"));
  fs.writeFileSync("hold-flex-rep.tmp.html", m[0].html);
  step(`pouch lead: Simon clicks price -> ${P} emailed to Simon only, no cost/margin, lead is his`);

  // 13. After it's taken, the link still offers the price button; Albert can price it too
  html = await page(f); assert(/Shimmie has this lead/.test(html) && html.includes("Price it on FlexPack"));
  await page(f, { price: "albert" }); m = take(); assert.equal(m.length, 1); assert.equal(m[0].to, "awaxman@cndprinting.com");
  assert.equal((await get(f.id)).ownerName, "Shimmie");
  step("already taken: price button still works, owner unchanged");

  // 14. Can't price (no size): says why, still nothing to the customer
  read = { options: [], assumptions: [], not_in_price: [], cannot_price_reason: "They didn't give a size.", other_items: "", size_given: false };
  let g = await make("ZZ Hold Flex Nosize", { productCategory: "Flexible Packaging" }); await hold.startSalesHold(prisma, g, {}); take();
  await page(await get(g.id), { price: "benjy" }); m = take();
  assert.equal(m.length, 1); assert.equal(m[0].to, "bwaxman@cndprinting.com"); assert(/Couldn't price/.test(m[0].subject) && /didn't give a size/.test(text(m[0].html)));
  assert(/add them as a note on the lead/.test(text(m[0].html)), "can't-price email tells them to add a note");
  step("can't price: email says why, nothing to the customer");

  // 14b. Albert gathered the specs himself: a note on the lead reaches the price read, ahead of the request
  read = { options: [job], assumptions: [], not_in_price: [], cannot_price_reason: "", other_items: "", size_given: true };
  let hn = await make("ZZ Hold Flex Note", { productCategory: "Flexible Packaging", commentary: "Website: we need pouches" });
  await prisma.leadNote.create({ data: { leadId: hn.id, body: "Called them: 5,000 stand-up pouches 5x8x3, matte, zipper", kind: "human", authorName: "Albert Waxman" } });
  await prisma.leadNote.create({ data: { leadId: hn.id, body: "AGENT SYSTEM NOTE", kind: "system", authorName: "Jessica" } });
  const r14 = await hold.priceForClaimer(prisma, hn.id, "albert"); m = take();
  assert(/Albert/.test(r14) || m.length === 1, r14); assert.equal(m.length, 1); assert.equal(m[0].to, "awaxman@cndprinting.com");
  assert(lastAsk.includes("Called them: 5,000 stand-up pouches") && lastAsk.indexOf("NOTES FROM OUR SALES TEAM") < lastAsk.indexOf("we need pouches"), lastAsk.slice(0, 400));
  assert(!lastAsk.includes("AGENT SYSTEM NOTE"), "system notes left out");
  assert(text(m[0].html).includes(P), "priced from the note");
  step("rep's note on the lead is read before the request; system notes left out");

  // 15. Jessica already working the lead: no separate pricing
  assert(/already working/.test(await page(await get(q.id), { price: "albert" }))); assert.equal(take().length, 0);
  step("Jessica already on it: button refuses");

  await clean(); for (const x of ["hold-receipt.tmp.html", "hold-flex-rep.tmp.html"]) try { if (!process.argv.includes("--keep")) fs.unlinkSync(x); } catch { /* */ }
  console.log("all good"); process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
