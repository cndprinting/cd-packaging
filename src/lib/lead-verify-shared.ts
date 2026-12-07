// Labels and types for lead verification, safe to import in the browser (lead-verify.ts uses node:dns / http).
export type Source = { url: string; type: "website" | "api" | "registry"; title: string; retrievedAt: string };
export type Check = "pass" | "weak" | "fail" | "conflict" | "not_checked";
export type Verdict = "verified" | "partially_verified" | "needs_review" | "dead_website" | "could_not_verify";

export const VERDICTS: Record<Verdict, { label: string; cls: string; hint: string }> = {
  verified: { label: "Verified", cls: "bg-emerald-100 text-emerald-800", hint: "Website is live, carries the company name, and nothing conflicts" },
  partially_verified: { label: "Partly verified", cls: "bg-sky-100 text-sky-800", hint: "Website is live but a check is weak (name not clearly on the site, no HTTPS...)" },
  needs_review: { label: "Needs review", cls: "bg-amber-100 text-amber-900", hint: "Something disagrees: the email domain, the name, or the website on the lead. Look before calling" },
  dead_website: { label: "Dead website", cls: "bg-red-100 text-red-800", hint: "Website doesn't load, or the domain is parked / for sale" },
  could_not_verify: { label: "Could not verify", cls: "bg-gray-100 text-gray-700", hint: "No website known or found" },
};

export type Verification = {
  verdict: Verdict;
  checkedAt: string;
  checks: { website: Check; nameMatch: Check; emailDomain: Check; address: Check; registry: Check };
  website: null | {
    url: string; finalUrl: string; status: number; https: boolean; parked: boolean; title: string | null;
    siteName: string | null; platform: string | null; copyrightYear: number | null; address: string | null;
    city: string | null; state: string | null; socials: { kind: string; url: string }[]; emails: string[]; foundBy: "lead" | "email" | "name";
  };
  proposals: { field: "website" | "city" | "state"; value: string; source: string }[];
  fda: { total: number; recalls: { date: string; classification: string; reason: string; product: string; status: string; number: string; url: string }[]; searchUrl: string };
  dsld: { total: number; url: string } | null;
  registry: { state: string; searchUrl: string | null; note: string };
  notes: string[];
  sources: Source[];
};

