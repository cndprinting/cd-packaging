// HARD RULE (Benjy 12/11/26, Racquet Rage incident): a customer never sees the AI talking.
// No refusals, no "I can't", no notes about PDFs, rules, or what it needs. If a draft reads
// like that, it is NOT sent; owners get an "I need help" email instead (see agentCustomerSend).
// Second incident of this kind (11/11/26 InSpec was the first), so this check sits on the one
// function every customer email goes through.

const AI_TALK: [RegExp, string][] = [
  [/\b(I'?m|I am) sorry,? but\b/i, "apology + refusal"],
  [/\bI (can'?t|cannot|am unable to|'m unable to|was unable to|wasn'?t able to) (produce|create|generate|write|draft|build|put together|complete|provide|determine|find|read|extract)\b/i, "says it can't do the job"],
  [/\b(unable|not able) to (produce|create|generate|draft|build) (the|this|a|an)\b/i, "says it can't do the job"],
  [/\bhard rules?\b/i, "mentions its rules"],
  [/\b(my|the) (instructions|rules|system prompt|guidelines) (require|say|tell|don'?t allow)/i, "mentions its instructions"],
  [/\bas an (AI|assistant|language model)\b/i, "says it is an AI"],
  [/\b(language model|system prompt|the model)\b/i, "AI wording"],
  [/\bcustomer[- ]facing\b/i, "internal wording"],
  [/\bestimator'?s (quote )?(PDF|pdf|document)\b/i, "internal wording about the estimator's PDF"],
  [/\b(the )?(attached|provided) (PDF|document|file) (is|does not|doesn'?t|only|contains no|has no)\b/i, "talks about the attached file"],
  [/\bdoes(n'?t| not) contain any (pricing|prices|price)\b/i, "says there is no pricing"],
  [/\bI don'?t have (the|enough|any) (numbers|pricing|prices|figures|information)\b/i, "says it lacks information"],
  [/\bnever invent\b|\binvent or alter\b/i, "mentions its rules"],
  [/\b(put together|build|write) the (email|quote) for\b/i, "talks about writing the email"],
  [/\[(insert|customer|name|price|company|placeholder)[^\]]*\]|\{\{[^}]+\}\}/i, "unfilled placeholder"],
];

const plain = (html: string) => String(html || "").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "'").replace(/\s+/g, " ").trim();

/** Why this text must not go to a customer, or "" if it reads like a normal email. */
export function aiTalkProblem(htmlOrText: string): string {
  const t = plain(htmlOrText);
  if (t.length < 20) return "the email is empty";
  for (const [re, why] of AI_TALK) if (re.test(t)) return why;
  return "";
}

/** A quote email must actually have prices in it. */
export function quoteDraftProblem(html: string | null | undefined): string {
  if (!html || !html.trim()) return "empty draft";
  const ai = aiTalkProblem(html);
  if (ai) return ai;
  if (!/\$\s?\d/.test(plain(html))) return "no price in the draft";
  return "";
}

export const plainText = plain;
