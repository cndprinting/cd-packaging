import Anthropic from "@anthropic-ai/sdk";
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
 * Nothing is read from or written to the database, and nothing is stored.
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

/** One model turn. The browser runs any tools the model asks for and calls again with the results. */
export async function siteAssistantTurn(context: SiteAssistantContext, messages: Msg[]): Promise<SiteAssistantTurn> {
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, code: "sampling_disabled", status: 503 };
  const client = new Anthropic();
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
