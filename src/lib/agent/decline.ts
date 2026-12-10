// Wording rules for declines (Benjy 12/10/26). Securance: Mary wrote "should have pricing later
// today ... but they will need to find someone that can foil stamp", and the agent emailed the
// customer a decline. Now a decline always waits for an owner's OK, and these are the checks.

/** Mary's own words say a price is coming. Used to overrule the AI when it reads a decline. */
export function maryStillQuoting(reply: string): boolean {
  const t = (reply || "").replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ");
  return t.split(/[.!?;,]|\s-\s|\bbut\b/i).some((s) =>
    !/\b(not|no|never|unable|cannot|can't|won't|don't)\b/i.test(s) && (
      /\b(should|will|i'll|we'll|can|going to|plan to)\b.{0,30}\b(have|get|send|quote|price|pricing)\b/i.test(s) ||
      /\b(pricing|price|quote)\b.{0,30}\b(today|tomorrow|soon|coming|shortly|this week|am|pm|monday|tuesday|wednesday|thursday|friday)\b/i.test(s) ||
      /\bworking on (it|this|the|pricing)/i.test(s)
    ));
}

/** An owner's reply to "Approve decline: X". Anything that isn't a plain yes or no keeps it on hold. */
export function declineAnswer(reply: string): "send" | "quote" | "hold" {
  const line = ((reply || "").split(/\r?\n/).map((s) => s.trim()).find(Boolean) || "").toLowerCase();
  if (/^(approved?|yes|ok|okay|send( it)?|go ahead)([\s,.!]+(please|send( it)?|thanks?|thank you|approved|go ahead))*[\s.!]*$/.test(line)) return "send";
  if (/^(no\b|don'?t\b|do not\b|quote it|we('re| are) quoting|we can (do|make|quote))/.test(line)) return "quote";
  return "hold";
}

/** Plain typed text to safe email HTML. */
export const textToHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").trim().split(/\n\s*\n/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");
