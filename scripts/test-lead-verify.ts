// Tests for the free lead verification (Simon 12/7/26). No network: pages and APIs are mocked.
// Run: npx tsx --test scripts/test-lead-verify.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { noPhones, scrub, isPrivateIp, safeFetch, companyInboxes, coreName, nameOnSite, verifyLead, type Page } from "../src/lib/lead-verify";

test("phone and fax numbers are stripped, other numbers stay", () => {
  for (const p of ["(305) 555-1212", "305-555-1212", "305.555.1212", "+1 305 555 1212", "1-800-555-1212", "+44 20 7946 0958"]) {
    assert.equal(noPhones(`Call ${p} today`).includes("555"), false, p);
    assert.equal(/\d{4}/.test(noPhones(`Call ${p} today`).replace(/\b20\d\d\b/g, "")), false, p);
  }
  assert.equal(noPhones("Tel: 305-555-1212, Miami, FL 33166"), "Miami, FL 33166");
  assert.equal(noPhones("123 Main St, Suite 400, Doral, FL 33172"), "123 Main St, Suite 400, Doral, FL 33172");
  assert.equal(noPhones("Founded 2019, $1,250,000 revenue, 12/07/2026"), "Founded 2019, $1,250,000 revenue, 12/07/2026");
  const deep = scrub({ a: ["fax 954-555-0000"], b: { c: "Phone: (954) 555-0101" }, n: 5 });
  assert.deepEqual(deep, { a: [""], b: { c: "" }, n: 5 });
});

test("private, loopback and link-local addresses are blocked", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ["8.8.8.8", "104.16.1.1", "172.32.0.1", "2606:4700::1111"]) assert.equal(isPrivateIp(ip), false, ip);
});

test("safeFetch refuses non-web schemes and internal hosts without connecting", async () => {
  assert.equal((await safeFetch("file:///etc/passwd")).error, "not http(s)");
  assert.equal((await safeFetch("ftp://example.com")).error, "not http(s)");
  assert.equal((await safeFetch("http://127.0.0.1:3001/api")).error, "private address");
  assert.equal((await safeFetch("http://169.254.169.254/latest/meta-data")).error, "private address");
  assert.equal((await safeFetch("http://[::1]/")).error, "private address");
  assert.equal((await safeFetch("http://localhost:5433/")).error, "private address"); // resolves to loopback
});

test("only company role inboxes on the company's own domain are kept", () => {
  assert.deepEqual(companyInboxes(["info@acme.com", "jane.doe@acme.com", "sales@gmail.com", "Orders@ACME.com", "support@shop.acme.com"], "www.acme.com"), ["info@acme.com", "orders@acme.com", "support@shop.acme.com"]);
});

test("company names compare without LLC / Inc / The", () => {
  assert.equal(coreName("The Sweet Tooth, LLC"), "sweet tooth");
  assert.equal(coreName("Garden of Life, Inc."), "garden of life");
  assert.equal(nameOnSite("Acme Nutrition LLC", { title: "Acme | Supplements", domain: "acmesupps.com", text: "" }), "pass");
  assert.equal(nameOnSite("Blue Ocean Labs", { title: "Home", domain: "bocean.com", text: "welcome to blue ocean" }), "pass");
  assert.equal(nameOnSite("Blue Ocean Labs", { title: "Home", domain: "xyz.com", text: "nothing here" }), "fail");
});

// ── Verdicts, with mocked pages and APIs ──
const html = (title: string, body = "", extra = "") => `<html><head><title>${title}</title>${extra}</head><body>${body} © 2026 All rights reserved. Lorem ipsum ${"text ".repeat(120)}</body></html>`;
const pages = (m: Record<string, Partial<Page>>) => async (url: string): Promise<Page> => {
  const p = m[url.replace(/\/$/, "")];
  return p ? { url, finalUrl: url, status: 200, html: "", ...p } : { url, finalUrl: url, status: 0, html: "", error: "domain not found" };
};
const noApis = async () => ({});
const now = new Date("2026-12-07T12:00:00Z");

test("verified: live site, name on it, email matches", async () => {
  const v = await verifyLead({ companyName: "Acme Nutrition LLC", website: "acmenutrition.com", contactEmail: "jo@acmenutrition.com", state: "FL" },
    { fetchPage: pages({ "https://acmenutrition.com": { html: html("Acme Nutrition | Vitamins", "Call 305-555-1212 or email info@acmenutrition.com") } }), json: noApis, now });
  assert.equal(v.verdict, "verified");
  assert.equal(JSON.stringify(v).includes("555-1212"), false, "no phone numbers saved");
  assert.deepEqual(v.website?.emails, ["info@acmenutrition.com"]);
  assert.ok(v.sources.every((s) => s.url && s.retrievedAt));
  assert.ok(v.registry.searchUrl?.startsWith("https://search.sunbiz.org/"));
});

test("needs review: contact email on a different domain", async () => {
  const v = await verifyLead({ companyName: "Acme Nutrition", website: "acmenutrition.com", contactEmail: "jo@otherco.com" },
    { fetchPage: pages({ "https://acmenutrition.com": { html: html("Acme Nutrition") } }), json: noApis, now });
  assert.equal(v.verdict, "needs_review");
  assert.equal(v.checks.emailDomain, "conflict");
});

test("partly verified: state on the site differs (HQ vs. plant), with a note", async () => {
  const ld = `<script type="application/ld+json">{"@type":"Organization","name":"Acme Nutrition","address":{"addressLocality":"Austin","addressRegion":"TX"}}</script>`;
  const v = await verifyLead({ companyName: "Acme Nutrition", website: "https://acmenutrition.com", state: "FL" },
    { fetchPage: pages({ "https://acmenutrition.com": { html: html("Acme Nutrition", "", ld) } }), json: noApis, now });
  assert.equal(v.verdict, "partially_verified");
  assert.equal(v.checks.address, "weak");
  assert.ok(v.notes.some((n) => n.includes("Lead says FL")));
});

test("needs review: the lead's website is dead but the contact's email domain is the company", async () => {
  const v = await verifyLead({ companyName: "3H Pharmaceuticals", website: "3hpharmaceuticals.com", contactEmail: "jo@3h.life" },
    { fetchPage: pages({ "https://3h.life": { html: html("3H Pharmaceuticals | Home") } }), json: noApis, now });
  assert.equal(v.verdict, "needs_review");
  assert.equal(v.proposals.length, 0, "never offers to replace a website the rep typed");
  assert.ok(v.notes.some((n) => n.includes("may be wrong")));
});

test("dead website: parked domain, and a domain that doesn't load", async () => {
  const parked = await verifyLead({ companyName: "Acme Nutrition", website: "acmenutrition.com" },
    { fetchPage: pages({ "https://acmenutrition.com": { html: "<title>acmenutrition.com</title>This domain is for sale! Buy this domain." } }), json: noApis, now });
  assert.equal(parked.verdict, "dead_website");
  const gone = await verifyLead({ companyName: "Acme Nutrition", website: "acmenutrition.com" }, { fetchPage: pages({}), json: noApis, now });
  assert.equal(gone.verdict, "dead_website");
});

test("website found from the contact's email is offered, not saved; free mail is ignored", async () => {
  const v = await verifyLead({ companyName: "Acme Nutrition", contactEmail: "jo@acmenutrition.com" },
    { fetchPage: pages({ "https://acmenutrition.com": { html: html("Acme Nutrition") } }), json: noApis, now });
  assert.equal(v.verdict, "verified");
  assert.deepEqual(v.proposals.map((p) => p.field), ["website"]);
  const g = await verifyLead({ companyName: "Zq", contactEmail: "jo@gmail.com" }, { fetchPage: pages({}), json: noApis, now });
  assert.equal(g.verdict, "could_not_verify");
});

test("a guessed name.com that isn't the company is not used", async () => {
  const v = await verifyLead({ companyName: "Blue Harbor Foods" },
    { fetchPage: pages({ "https://blueharborfoods.com": { html: html("Real estate listings", "homes for sale") } }), json: noApis, now });
  assert.equal(v.verdict, "could_not_verify");
});

test("FDA recalls only count when the firm name matches", async () => {
  const json = async (url: string) => url.includes("/food/") ? { results: [
    { recalling_firm: "Acme Nutrition, LLC", recall_initiation_date: "20250102", classification: "Class II", reason_for_recall: "Undeclared milk", status: "Terminated", recall_number: "F-1-2025", product_description: "Protein" },
    { recalling_firm: "Acme Nutrition Partners of Ohio", recall_initiation_date: "20240101", classification: "Class I", reason_for_recall: "x", status: "Ongoing", recall_number: "F-2-2024" },
  ] } : {};
  const v = await verifyLead({ companyName: "Acme Nutrition" }, { fetchPage: pages({}), json, now });
  assert.equal(v.fda.total, 1);
  assert.equal(v.fda.recalls[0].date, "2025-01-02");
});
