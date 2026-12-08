import Anthropic from "@anthropic-ai/sdk";
import { createHash } from "crypto";
import { prisma } from "@/lib/prisma";
import kb from "./site-assistant-kb.json";

/**
 * The AI assistant on cndprinting.com (Benjy 12/3/26: "build the real AI on Godzilla first").
 *
 * The website runs the conversation and its tools (die search, plan card, flexible price, request
 * cards) in the visitor's browser. This server only does the part that needs the Claude API key:
 * one model turn at a time. The rules, C&D facts and tool list live HERE (site-assistant-kb.json,
 * written by tools/export_assistant_kb.mjs in the website repo), so a visitor cannot swap in a
 * different prompt and use C&D's key as a general chatbot.
 *
 * No conversation is read from or written to the database. The one thing kept is a count of
 * turns per visitor per day (overDailyAllowance below), under a scrambled id, not the address.
 */
export const SITE_ASSISTANT_MODEL = "claude-opus-5-5";
const MAX_TOKENS = 4000;          // includes the model's thinking; replies themselves are short
const MAX_MESSAGES = 60;
const MAX_BODY_CHARS = 220_000;
const ALLOWED_BLOCKS = new Set(["text", "tool_use", "tool_result", "thinking", "redacted_thinking", "fallback"]);

type Block = Record<string, unknown> & { type: string };
type Msg = { role: "user" | "assistant"; content: string | Block[] };
export type SiteAssistantContext = { now?: unknown; page?: unknown; plan?: unknown; name?: unknown; industry?: unknown; sent?: unknown; draft?: unknown; opened?: unknown };

const line = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001F]+/g, " ").trim().slice(0, max);

/** The part of the prompt that is the same for every visitor: cached by the API. */
const STATIC_SYSTEM = [kb.rules, kb.facts, kb.industries].filter(Boolean).join("\n\n");

/** The part that changes: the time, the page they are on and their plan card. Sizes are capped. */
function dynamicSystem(c: SiteAssistantContext): string {
  const page = /^[a-z0-9-]{1,40}$/.test(String(c.page || "")) ? String(c.page) : "home";
  const now = /^[A-Za-z0-9 ,:]{6,80}$/.test(String(c.now || "")) ? String(c.now) : new Date().toLocaleString("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  let plan = "{}";
  try { plan = JSON.stringify(c.plan && typeof c.plan === "object" ? c.plan : {}).slice(0, 4000); } catch { /* keep {} */ }
  const name = line(c.name, 80), industry = line(c.industry, 80), sent = line(c.sent, 300), draft = line(c.draft, 300), opened = line(c.opened, 160);
  return [
    industry ? `The customer told you their industry: ${industry}. Speak to it.\n` : "",
    `Right now: ${now} Eastern time. The customer is on the ${page} page of cndprinting.com.`,
    `Their plan so far (JSON): ${plan}`,
    [name ? `Their name: ${name}.` : "", sent ? `Requests they sent to C&D in this conversation: ${sent}.` : "", draft ? `A request card is on screen waiting for them to send: ${draft}.` : ""].filter(Boolean).join(" "),
    opened,
    "The conversation with the customer follows.",
  ].filter(Boolean).join("\n");
}

/** Checks the conversation the browser sent. Returns the cleaned messages, or a reason it was refused. */
export function cleanMessages(raw: unknown): { messages: Msg[] } | { error: string } {
  if (!Array.isArray(raw) || !raw.length) return { error: "No conversation" };
  if (raw.length > MAX_MESSAGES) return { error: "Conversation too long" };
  let size = 0;
  const out: Msg[] = [];
  for (const m of raw) {
    if (!m || (m.role !== "user" && m.role !== "assistant")) return { error: "Bad message" };
    if (typeof m.content === "string") {
      const text = m.content.slice(0, 6000);
      if (!text.trim()) return { error: "Empty message" };
      size += text.length;
      out.push({ role: m.role, content: text });
    } else if (Array.isArray(m.content) && m.content.length && m.content.length <= 40) {
      for (const b of m.content) {
        if (!b || typeof b !== "object" || !ALLOWED_BLOCKS.has(String(b.type))) return { error: "Bad message content" };
        if (b.type === "tool_result" && m.role !== "user") return { error: "Bad message content" };
        if ((b.type === "tool_use" || b.type === "thinking" || b.type === "redacted_thinking" || b.type === "fallback") && m.role !== "assistant") return { error: "Bad message content" };
      }
      size += JSON.stringify(m.content).length;
      out.push({ role: m.role, content: m.content as Block[] });
    } else return { error: "Bad message" };
    if (size > MAX_BODY_CHARS) return { error: "Conversation too long" };
  }
  if (out[0].role !== "user" || out[out.length - 1].role !== "user") return { error: "Bad conversation order" };
  return { messages: out };
}

const withoutThinking = (messages: Msg[]): Msg[] => messages.map((m) => typeof m.content === "string" ? m
  : { role: m.role, content: m.content.filter((b) => b.type !== "thinking" && b.type !== "redacted_thinking" && b.type !== "fallback") })
  .filter((m) => typeof m.content === "string" || m.content.length > 0);

export type SiteAssistantTurn =
  | { ok: true; content: Block[]; stop: string; model: string }
  | { ok: false; code: "refused" | "rate_limited" | "upstream_error" | "invalid_request" | "sampling_disabled"; status: number };

/**
 * Daily allowance per visitor (Benjy 12/7/26). The 10-minute limits in the route live in each
 * server's memory, so they do not add up across servers and forget on a restart. This count is in
 * the database, so it holds everywhere: one row per visitor per day in "SiteAssistantUse".
 *
 * 120 turns a day is far more than a buyer uses (a question is 1 to 8 turns, a whole conversation
 * is capped at 60 messages). Change it without a deploy: SITE_ASSISTANT_DAILY_TURNS in Vercel.
 *
 * The visitor's address is never stored: the row holds a one-way scramble of it that changes every
 * day. Rows older than two weeks are cleared as we go. If the database cannot be reached the turn
 * is allowed; the in-memory limits and the spend limit on the key still apply.
 *
 * Counts this turn. True when the visitor is over the allowance.
 */
export async function overDailyAllowance(ip: string): Promise<boolean> {
  if (!ip || ip === "unknown") return false;
  const db = prisma;
  if (!db) return false;
  const limit = Math.max(1, Math.floor(Number(process.env.SITE_ASSISTANT_DAILY_TURNS)) || 120);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());   // 2026-12-07
  const visitor = createHash("sha256").update(`${day}|${ip}|${process.env.NEXTAUTH_SECRET || ""}`).digest("hex").slice(0, 32);
  try {
    const rows = await db.$queryRaw<{ turns: number }[]>`
      INSERT INTO "SiteAssistantUse" ("day", "visitor", "turns", "updatedAt") VALUES (${day}, ${visitor}, 1, now())
      ON CONFLICT ("day", "visitor") DO UPDATE SET "turns" = "SiteAssistantUse"."turns" + 1, "updatedAt" = now()
      RETURNING "turns"`;
    const turns = Number(rows[0]?.turns || 0);
    if (turns === limit + 1) console.warn("[site assistant] a visitor reached the daily allowance of", limit, "turns; guided mode for them until tomorrow");
    if (Math.random() < 0.01) {
      const old = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() - 14 * 86400000));
      await db.$executeRaw`DELETE FROM "SiteAssistantUse" WHERE "day" < ${old}`;
    }
    return turns > limit;
  } catch (e) {
    console.error("[site assistant] daily allowance could not be counted, turn allowed:", e instanceof Error ? e.message : e);
    return false;
  }
}

/** One model turn. The browser runs any tools the model asks for and calls again with the results. */
export async function siteAssistantTurn(context: SiteAssistantContext, messages: Msg[]): Promise<SiteAssistantTurn> {
  // The website assistant can run on its own key (Benjy 12/7/26), so a monthly spend limit set on
  // that key in the Anthropic Console caps what the public can cost us and can never stop Jessica,
  // who stays on ANTHROPIC_API_KEY. Until SITE_ASSISTANT_ANTHROPIC_KEY is set, both share one key.
  const apiKey = process.env.SITE_ASSISTANT_ANTHROPIC_KEY || process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return { ok: false, code: "sampling_disabled", status: 503 };
  const client = new Anthropic({ apiKey });
  const base = {
    model: SITE_ASSISTANT_MODEL,
    max_tokens: MAX_TOKENS,
    // Two blocks: the fixed rules and facts (cached), then this visitor's page and plan.
    system: [
      { type: "text", text: STATIC_SYSTEM, cache_control: { type: "ephemeral" } },
      { type: "text", text: dynamicSystem(context) },
    ],
    tools: kb.tools,
    thinking: { type: "adaptive" },
    output_config: { effort: "low" },
  };

  // First choice: with a fallback model for the rare request the safety classifiers decline.
  // If the API does not accept that option, or objects to replayed thinking, ask again the plain way.
  const attempts: Array<() => Promise<unknown>> = [
    () => (client.beta.messages.create as (b: unknown) => Promise<unknown>)({ ...base, messages, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }),
    () => (client.messages.create as (b: unknown) => Promise<unknown>)({ ...base, messages: withoutThinking(messages) }),
  ];
  let lastStatus = 502;
  for (let i = 0; i < attempts.length; i++) {
    try {
      const msg = (await attempts[i]()) as { content?: Block[]; stop_reason?: string; model?: string; usage?: Record<string, unknown> };
      console.log("[site assistant]", JSON.stringify({ model: msg.model, stop: msg.stop_reason, attempt: i + 1, usage: msg.usage }));
      if (msg.stop_reason === "refusal") return { ok: false, code: "refused", status: 200 };
      return { ok: true, content: msg.content || [], stop: msg.stop_reason || "end_turn", model: msg.model || SITE_ASSISTANT_MODEL };
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) return { ok: false, code: "rate_limited", status: 429 };
      // The key has hit its spend limit, has no credit, or is not accepted. Nothing the visitor did:
      // answer "switched off" so the page drops to its step-by-step guided mode instead of an error.
      if (e instanceof Anthropic.APIError && (e.status === 401 || e.status === 403 || /usage limits|credit balance|spend limit/i.test(e.message || ""))) {
        console.error("[site assistant] KEY LIMIT OR KEY PROBLEM, assistant is in guided mode until fixed:", e.status, e.message);
        return { ok: false, code: "sampling_disabled", status: 503 };
      }
      if (e instanceof Anthropic.BadRequestError) {       // try the plain request once; if that is also refused, it is our request that is wrong
        lastStatus = 400;
        console.warn("[site assistant] 400 on attempt", i + 1, e.message);
        continue;
      }
      if (e instanceof Anthropic.APIError) { console.error("[site assistant] API error", e.status, e.message); return { ok: false, code: "upstream_error", status: 502 }; }
      console.error("[site assistant] failed", e);
      return { ok: false, code: "upstream_error", status: 502 };
    }
  }
  return { ok: false, code: lastStatus === 400 ? "invalid_request" : "upstream_error", status: lastStatus === 400 ? 400 : 502 };
}
