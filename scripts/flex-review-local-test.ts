// LAPTOP ONLY. Runs flexible-packaging leads through Jessica end to end on the laptop database, with
// Microsoft email and Claude replaced by stand-ins in this script. Nothing leaves the laptop.
//   npx tsx scripts/flex-review-local-test.ts [--keep]
import fs from "fs";
import assert from "node:assert";
const env = Object.fromEntries(fs.readFileSync("C:/dev/cd-packaging/.env.development.local", "utf8").split(/\r?\n/).filter((l) => /^[A-Z_0-9]+=/.test(l)).map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, "")]; }));
if (!/localhost|127\.0\.0\.1/.test(env.DATABASE_URL || "")) { console.error("REFUSING: the database is not on this laptop."); process.exit(1); }
Object.assign(process.env, env, { AGENT_ENABLED: "true", AGENT_WEEKEND_SENDS: "true", AZURE_TENANT_ID: "x", AZURE_CLIENT_ID: "x", AZURE_CLIENT_SECRET: "x", ANTHROPIC_API_KEY: "x", AGENT_TEST_TO: "" });

type Mail = { to: string; cc: string; subject: string; html: string };
const sent: Mail[] = []; let inbox: any[] = []; let read: any = null; let claudeDown = false; const drafts: Record<string, any> = {}; const forwards: any[] = [];
const json = (o: any, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });
const rec = (m: any): Mail => ({ to: (m.toRecipients || []).map((r: any) => r.emailAddress.address).join(","), cc: (m.ccRecipients || []).map((r: any) => r.emailAddress.address).join(","), subject: m.subject, html: m.body?.content || "" });
let n = 0;
globalThis.fetch = (async (u: any, init: any = {}) => {
  const url = String(u?.url || u); let body: any = {}; try { body = JSON.parse(String(init.body || "{}")); } catch { /* */ }
  if (url.includes("api.anthropic.com")) {
    if (claudeDown) return json({ type: "error", error: { type: "invalid_request_error", message: "credit balance too low" } }, 400);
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
  const agent = await import("../src/lib/agent/agent"); const flex = await import("../src/lib/agent/flex-quote"); const { pollAgentInbox } = await import("../src/lib/agent/inbox");
  await prisma.lead.deleteMany({ where: { companyName: { startsWith: "ZZ Flex" } } });
  const get = (id: string) => prisma.lead.findUnique({ where: { id } });
  const make = (name: string, x: any = {}) => prisma.lead.create({ data: { companyName: name, contactName: "Jennifer Neuren", contactEmail: `${name.replace(/\W/g, "").toLowerCase()}@example.com`, productCategory: "Flexible Packaging", source: "inbound", pipelineStage: "LEAD", ownerName: "Jessica", commentary: "2,000 zipper pouches, 3x5ish, matte", intakeRaw: JSON.stringify({ Product: "Pouches, sachets or rollstock" }), ...x } });
  const job = { product: "flat_pouch", quantity: 2000, skus: 1, width_in: 3, height_in: 5, structure: "matte_barrier", zipper: "ptc", colors: "cmyk_w" };
  const good = { options: [job], assumptions: ["3x5 finished size", "Standard matte barrier film"], not_in_price: ["Tear notches"], cannot_price_reason: "", other_items: "" };
  const take = () => sent.splice(0);
  const msg = (from: string, subject: string, text: string, o: any = {}) => ({ id: "i" + ++n, internetMessageId: "mid" + n, subject, from: { emailAddress: { address: from } }, toRecipients: [], ccRecipients: [], bodyPreview: text.slice(0, 200), _body: text, receivedDateTime: new Date(Date.now() + 1000).toISOString(), hasAttachments: false, conversationId: "c" + n, ...o });
  const customers = (m: Mail[]) => m.filter((x) => /@example\.com/.test(x.to));
  const step = (s: string) => console.log("ok  " + s);

  // 1. Priced: only Nitay hears, Mary and the customer don't
  read = good; let l = await make("ZZ Flex One"); await agent.kickoffAgent(prisma, l); let m = take(); l = await get(l.id);
  assert.equal(m.length, 1); assert.equal(m[0].to, "nlaor@cndprinting.com"); assert(!/mbitting|sjacoby|example\.com/.test(m[0].cc), m[0].cc); assert(m[0].html.includes("$943.92"));
  assert.equal(l.agentStatus, "flex_review"); assert(!String(l.commentary).includes("566.35"), "cost must not land on the card");
  fs.writeFileSync(process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "flex-email.tmp.html", m[0].html); step("priced, sent to Nitay only");
  // artwork ask afterwards keeps the log
  await agent.requestArtwork(prisma, { ...l, agentLog: null }); take(); assert((await get(l.id)).agentLog.includes("Flexible quote sent to Nitay")); step("artwork ask keeps the log");
  // 2. Reply with a change is held once; plain approval sends once
  inbox = [msg("nlaor@cndprinting.com", "Re: Approve flexible quote: ZZ Flex One", "approved but make it $1,100")]; await pollAgentInbox(prisma); await pollAgentInbox(prisma); m = take();
  assert.equal(m.length, 1); assert(/^Not sent yet/.test(m[0].subject)); assert.equal((await get(l.id)).agentStatus, "flex_review"); step("a yes with a change is held, told once");
  const stale = msg("nlaor@cndprinting.com", "Re: Approve flexible quote: ZZ Flex One", "approved", { receivedDateTime: new Date(Date.now() - 3600e3).toISOString() });
  inbox = [stale]; await pollAgentInbox(prisma); assert.equal(take().length, 0); step("an old approval is ignored");
  inbox = [msg("someone@example.org", "Re: Approve flexible quote: ZZ Flex One", "approved")]; await pollAgentInbox(prisma); assert.equal(customers(take()).length, 0); step("a stranger can't approve");
  inbox = [msg("nlaor@cndprinting.com", "Re: Approve flexible quote: ZZ Flex One", "Approved, thanks")]; await pollAgentInbox(prisma); await pollAgentInbox(prisma); m = take(); l = await get(l.id);
  assert.equal(customers(m).length, 1); assert(customers(m)[0].html.includes("$943.92")); assert.equal(l.agentStatus, "sent"); assert(l.agentQuote.includes("$943.92") && !/Hi Jennifer/.test(l.agentQuote)); assert(l.agentNextAt); step("approved by reply: sent once, follow-ups on");
  assert.equal(await flex.sendFlexQuote(prisma, { ...l, agentDraft: "x $5" }), "This one was already handled."); step("no double send");
  // 3. Can't price: blank blocks sending; he types one; under $500 goes to Lost
  read = { options: [], assumptions: [], not_in_price: [], cannot_price_reason: "They want a spout.", other_items: "none" }; l = await make("ZZ Flex Two"); await agent.kickoffAgent(prisma, l); m = take(); l = await get(l.id);
  assert.equal(m.length, 1); assert(/^Price flexible quote/.test(m[0].subject) && m[0].html.includes("They want a spout.") && !/Mary is pricing/.test(m[0].html));
  assert.equal(await flex.sendFlexQuote(prisma, l), "Fill in the price first."); assert.equal(await flex.sendFlexQuote(prisma, l, l.agentDraft.replace("$____", "$450.00")), ""); l = await get(l.id); assert.equal(l.pipelineStage, "LOST"); assert.equal(customers(take()).length, 1); step("hand-priced; under $500 parked in Lost");
  // 4. Pouch plus a carton: Mary gets only her part; her price goes to Nitay; customer reply reprices
  read = { ...good, other_items: "100 to 150 counter display boxes" }; l = await make("ZZ Flex Three"); await agent.kickoffAgent(prisma, l); m = take();
  assert.equal(m.length, 2); assert(m.some((x) => x.to.startsWith("mbitting") && x.html.includes("100 to 150 counter display boxes"))); l = await get(l.id);
  inbox = [msg("mbitting@cndprinting.com", "Re: Quote needed: ZZ Flex Three", "150 boxes $600", { conversationId: l.agentMaryConvId })]; await pollAgentInbox(prisma); assert.equal(take().length, 0); assert.equal(forwards.length, 1); assert.equal(forwards[0].toRecipients[0].emailAddress.address, "nlaor@cndprinting.com"); assert.equal((await get(l.id)).agentStatus, "flex_review"); step("mixed job: Mary's part to Mary, her price to Nitay");
  read = { ...good, options: [{ ...job, quantity: 5000 }], other_items: "display boxes" }; inbox = [msg("zzflexthree@example.com", "Re: Your quote", "Actually make it 5,000")]; await pollAgentInbox(prisma); m = take();
  assert.equal(m.length, 1); assert.equal(m[0].to, "nlaor@cndprinting.com"); assert(m[0].html.includes("5,000 flat pouches")); step("customer change repriced for Nitay, Mary not asked twice");
  // 5. Nitay to Mary / takes over
  assert(await flex.flexToMary(prisma, await get(l.id))); m = take(); l = await get(l.id); assert.equal(l.agentStatus, "awaiting_mary"); assert(m.every((x) => x.to.startsWith("mbitting"))); assert.equal(m.length, 1); step("sent to Mary instead");
  read = good; l = await make("ZZ Flex Four"); await agent.kickoffAgent(prisma, l); take(); assert(await flex.flexTakeOver(prisma, await get(l.id))); l = await get(l.id); assert.equal(l.agentStatus, "owner_handling"); assert.equal(l.ownerName, "Nitay"); assert.equal(take().length, 0); step("Nitay takes it over");
  // 6. Claude down, and reminders stop at three
  claudeDown = true; l = await make("ZZ Flex Five"); await agent.kickoffAgent(prisma, l); m = take(); claudeDown = false; assert(/^Price flexible quote/.test(m[0].subject)); step("AI down: still reaches Nitay");
  for (let i = 0; i < 4; i++) await flex.remindFlex(prisma, await get(l.id)); m = take(); assert.equal(m.length, 4); assert(/still waiting/.test(m[3].subject)); assert.equal((await get(l.id)).agentNextAt, null); step("three reminders, then the owners");
  // 7. Cartons and the off switch still go to Mary
  l = await make("ZZ Flex Six", { productCategory: "Folding Carton", intakeRaw: null }); await agent.kickoffAgent(prisma, l); m = take(); assert(m.length === 1 && m[0].to.startsWith("mbitting")); step("cartons still go to Mary");
  process.env.FLEX_TO_NITAY = "off"; l = await make("ZZ Flex Seven"); await agent.kickoffAgent(prisma, l); m = take(); assert(m[0].to.startsWith("mbitting")); delete process.env.FLEX_TO_NITAY; step("off switch: back to Mary");
  inbox = [];
  if (process.argv.includes("--keep")) { read = good; l = await make("ZZ Flex Page"); await agent.kickoffAgent(prisma, l); l = await get(l.id); console.log(`http://localhost:3001/agent?id=${l.id}&token=${l.agentToken}&do=flex`); }
  else await prisma.lead.deleteMany({ where: { companyName: { startsWith: "ZZ Flex" } } });
  console.log("all good"); process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
