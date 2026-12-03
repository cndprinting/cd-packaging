import { NextRequest } from "next/server";
import { clientIp, fromOurSite, preflight, reply, throttle } from "@/lib/site-public";
import { cleanMessages, siteAssistantTurn } from "@/lib/site-assistant";

/**
 * Public website endpoint: one turn of the AI assistant on cndprinting.com (12/3/26).
 * The page sends the conversation so far; this answers with what the assistant says next, or
 * with the tools it wants the page to run (die search, plan card, price, request card).
 * No login. It reads and writes nothing in the database and keeps nothing.
 *
 * Switch it off without a deploy: set SITE_ASSISTANT=0 in Vercel. The page then falls back to its
 * step-by-step guided mode.
 *
 * Answers:
 *   { ok: true, content: [...], stop: "end_turn" | "tool_use" | ..., model }
 *   { ok: false, code: "rate_limited" | "refused" | "sampling_disabled" | "invalid_request" | "upstream_error" }
 */
export const maxDuration = 60;

const tooMany = throttle(60);            // per visitor address, per 10 minutes; one question can take several turns
const tooManyOverall = throttle(1500);   // everyone together on this server instance, per 10 minutes

export async function OPTIONS(req: NextRequest) {
  return preflight(req);
}

export async function POST(req: NextRequest) {
  if (!fromOurSite(req)) return reply(req, { ok: false, code: "invalid_request", error: "Not allowed from this address" }, 403);
  if (process.env.SITE_ASSISTANT === "0") return reply(req, { ok: false, code: "sampling_disabled" }, 503);
  if (tooMany(clientIp(req)) || tooManyOverall("all")) return reply(req, { ok: false, code: "rate_limited" }, 429);

  let b: { context?: unknown; messages?: unknown };
  try { b = await req.json(); } catch { return reply(req, { ok: false, code: "invalid_request" }, 400); }
  if (!b || typeof b !== "object") return reply(req, { ok: false, code: "invalid_request" }, 400);

  const checked = cleanMessages(b.messages);
  if ("error" in checked) return reply(req, { ok: false, code: "invalid_request", error: checked.error }, 400);

  const context = b.context && typeof b.context === "object" ? (b.context as Record<string, unknown>) : {};
  const turn = await siteAssistantTurn(context, checked.messages);
  if (!turn.ok) return reply(req, { ok: false, code: turn.code }, turn.status);
  return reply(req, turn);
}
