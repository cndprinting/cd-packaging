import { NextRequest, NextResponse } from "next/server";

/**
 * Shared by the public website endpoints under /api/public/site (forms, artwork upload,
 * flexible price, flexible checkout). The new cndprinting.com pages call these straight from
 * the visitor's browser, so every one of them answers the browser's cross-site check (CORS)
 * for our own site addresses only.
 */
const DEFAULT_ORIGINS = [
  "https://www.cndprinting.com",
  "https://cndprinting.com",
  "https://cnd-site-review.vercel.app",
  "http://localhost:3220",
];
export function allowedOrigins(): string[] {
  const extra = (process.env.SITE_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  return [...DEFAULT_ORIGINS, ...extra];
}
export function cors(req: NextRequest): Record<string, string> {
  const origin = req.headers.get("origin") || "";
  const h: Record<string, string> = { Vary: "Origin" };
  if (allowedOrigins().includes(origin)) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    h["Access-Control-Allow-Headers"] = "Content-Type";
    h["Access-Control-Max-Age"] = "86400";
  }
  return h;
}
export const reply = (req: NextRequest, body: unknown, status = 200) => NextResponse.json(body, { status, headers: cors(req) });
export const preflight = (req: NextRequest) => new NextResponse(null, { status: 204, headers: cors(req) });
export const fromOurSite = (req: NextRequest) => allowedOrigins().includes(req.headers.get("origin") || "");
export const clientIp = (req: NextRequest) => (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";

/** Best-effort throttle. Serverless instances do not share memory, so this only slows a burst
 *  hitting one instance. Returns a function: true when this address has gone over the limit. */
export function throttle(max: number, windowMs = 10 * 60 * 1000) {
  const hits = new Map<string, number[]>();
  return (ip: string): boolean => {
    const now = Date.now(), list = (hits.get(ip) || []).filter((t) => now - t < windowMs);
    list.push(now);
    hits.set(ip, list);
    if (hits.size > 5000) hits.clear();
    return list.length > max;
  };
}

/**
 * The "are you a person" check on the website forms (Cloudflare Turnstile; Benjy 12/7/26, after
 * a run of scripted form spam). The page gets a one-time token from Cloudflare and sends it with
 * the form as `ts`; this asks Cloudflare whether that token is good.
 *
 * Off until TURNSTILE_SECRET_KEY is set in Vercel, so the code can ship before the keys exist.
 * Switch it off again without a deploy by removing that variable.
 *
 *   "off"          no key set, nothing checked
 *   "ok"           Cloudflare says a person sent it
 *   "failed"       no token, a used or made-up token: turn the request away
 *   "unavailable"  Cloudflare could not be reached, or OUR key is wrong: let the request through.
 *                  Losing a real quote request is worse than letting one piece of spam in.
 */
export type HumanCheck = "off" | "ok" | "failed" | "unavailable";
export async function humanCheck(req: NextRequest, token: unknown): Promise<HumanCheck> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return "off";
  const t = typeof token === "string" ? token.trim() : "";
  if (!t || t.length > 2048) return "failed";
  try {
    const body = new URLSearchParams({ secret, response: t });
    const ip = clientIp(req);
    if (ip !== "unknown") body.set("remoteip", ip);
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body, signal: AbortSignal.timeout(8000) });
    if (!r.ok) { console.error("[Godzilla SITE] captcha check answered", r.status); return "unavailable"; }
    const j = (await r.json()) as { success?: boolean; "error-codes"?: string[] };
    if (j.success) return "ok";
    const codes = j["error-codes"] || [];
    if (codes.some((c) => c === "missing-input-secret" || c === "invalid-input-secret" || c === "internal-error")) {
      console.error("[Godzilla SITE] captcha check is not working, letting requests through:", codes.join(", "));
      return "unavailable";
    }
    return "failed";
  } catch (e) {
    console.error("[Godzilla SITE] captcha check could not be reached, letting the request through:", e instanceof Error ? e.message : e);
    return "unavailable";
  }
}

export const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
export const validEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

/** Reference the visitor can quote on the phone: W-yymmdd-XXXX. */
export const newRef = () => {
  const d = new Date(), p = (n: number) => String(n).padStart(2, "0");
  const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let r = "";
  for (let i = 0; i < 4; i++) r += A[Math.floor(Math.random() * A.length)];
  return `W-${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}-${r}`;
};

/** A file the visitor uploaded through /api/public/site/upload. Only our own storage is accepted. */
export function ourUpload(v: unknown): string {
  try {
    const u = new URL(clean(v, 600));
    if (u.protocol === "https:" && u.hostname.endsWith(".public.blob.vercel-storage.com") && u.pathname.startsWith("/website-uploads/")) return u.href;
  } catch { /* no file, or not ours */ }
  return "";
}
