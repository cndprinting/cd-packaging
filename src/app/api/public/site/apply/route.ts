import { NextRequest } from "next/server";
import { allowedOrigins, clean, clientIp, humanCheck, newRef, preflight, reply, throttle, validEmail } from "@/lib/site-public";
import { sendEmail } from "@/lib/email/graph-client";

/**
 * Job application form on the website's About page (Benjy 12/14/26: the page told applicants to
 * email info@cndprinting.com; "just make it a form and sent to me and the sales team").
 *
 * This is NOT a lead. It never reaches /api/intake, the pipeline or Jessica, and nothing is saved
 * in the database or in file storage: the application is emailed to the people below with the
 * resume attached, and that is all. The applicant gets no email from us, only the message on the page.
 *
 * Careers pages (Benjy 12/18/26: a Careers section with three senior sales roles; "Allow candidates to apply
 * confidentially. Confirm where applications should be routed before activating the form."). Those pages send
 * kind "sales" with two more answers, the applicant's location and LinkedIn profile, and a resume OR a LinkedIn
 * profile is enough. A sales application goes to SALES_NOTIFY below, not to the whole list above, and the email
 * says it is confidential: the page promises we do not contact a current employer or references without permission.
 *
 * Same guards as the other website forms: our own site addresses only, the hidden bot field, the
 * "are you a person" check when it is switched on, a per-address throttle, and a test flag so the
 * review site can prove the connection without sending anything.
 */
export const maxDuration = 30;

// Benjy, Albert, Simon and Nitay (Benjy 12/14/26: "add Nitay too"). JOB_APPLY_NOTIFY (comma separated) replaces the list without a code change.
const NOTIFY = (process.env.JOB_APPLY_NOTIFY || "bwaxman@cndprinting.com,awaxman@cndprinting.com,sjacoby@cndprinting.com,nlaor@cndprinting.com")
  .split(",").map((e) => e.trim().toLowerCase()).filter((e) => /@cndprinting\.com$/.test(e));

// Sales applications from the Careers pages (see the note above). SALES_APPLY_NOTIFY (comma separated) replaces the list.
const SALES_NOTIFY = (process.env.SALES_APPLY_NOTIFY || "bwaxman@cndprinting.com")
  .split(",").map((e) => e.trim().toLowerCase()).filter((e) => /@cndprinting\.com$/.test(e));

const tooMany = throttle(4);
const MAX_BYTES = 2 * 1024 * 1024;   // a resume; also keeps the request and the email under their size caps
// The content type is decided here from the extension, and the file's first bytes must agree with it.
const TYPES: Record<string, { type: string; magic: number[] }> = {
  pdf: { type: "application/pdf", magic: [0x25, 0x50, 0x44, 0x46] },                                                             // %PDF
  docx: { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: [0x50, 0x4b, 0x03, 0x04] },   // zip
  doc: { type: "application/msword", magic: [0xd0, 0xcf, 0x11, 0xe0] },
};
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function OPTIONS(req: NextRequest) {
  return preflight(req);
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin") || "";
  if (!allowedOrigins().includes(origin)) return reply(req, { error: "Not allowed from this address" }, 403);

  let b: any;
  try { b = await req.json(); } catch { return reply(req, { error: "Could not read the form. If you attached a file, try a smaller one." }, 400); }
  if (!b || typeof b !== "object") return reply(req, { error: "Could not read the form" }, 400);

  const name = clean(b.name, 120), email = clean(b.email, 200).toLowerCase(), phone = clean(b.phone, 40);
  const position = clean(b.position, 160), message = clean(b.message, 3000), page = clean(b.page, 300);
  if (!name) return reply(req, { error: "Please add your name" }, 400);
  if (!validEmail(email)) return reply(req, { error: "Please add a valid email address" }, 400);
  if (!position) return reply(req, { error: "Please add the position you are interested in" }, 400);
  const sales = clean(b.kind, 20) === "sales", location = clean(b.location, 120);
  let linkedin = clean(b.linkedin, 200);
  if (linkedin && !/^(https?:\/\/)?([a-z0-9-]+\.)?linkedin\.com\/[^\s<>"'`]+$/i.test(linkedin)) return reply(req, { error: "Please add the link to your LinkedIn profile, for example linkedin.com/in/yourname" }, 400);
  if (linkedin && !/^https?:\/\//i.test(linkedin)) linkedin = "https://" + linkedin;
  if (sales && phone.replace(/\D/g, "").length < 7) return reply(req, { error: "Please add a phone number we can reach you at" }, 400);
  if (sales && !location) return reply(req, { error: "Please add the city and state you work from" }, 400);

  // The resume, when there is one: PDF or Word, 2 MB, and it has to be what its name says it is.
  let resume: { name: string; contentType: string; base64Content: string; bytes: number } | null = null;
  const fileName = clean(b.fileName, 160), fileData = typeof b.fileData === "string" ? b.fileData : "";
  if (fileData) {
    const ext = (fileName.match(/\.([A-Za-z0-9]{2,5})$/)?.[1] || "").toLowerCase(), kind = TYPES[ext];
    if (!kind) return reply(req, { error: "Please attach your resume as a PDF or Word file." }, 400);
    if (fileData.length > Math.ceil(MAX_BYTES / 3) * 4 + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(fileData)) return reply(req, { error: "That file is over 2 MB. Please attach a smaller PDF." }, 400);
    const buf = Buffer.from(fileData, "base64");
    if (!buf.length || buf.length > MAX_BYTES) return reply(req, { error: "That file is over 2 MB. Please attach a smaller PDF." }, 400);
    if (!kind.magic.every((v, i) => buf[i] === v)) return reply(req, { error: "We could not read that file. Please attach your resume as a PDF or Word file." }, 400);
    const safe = fileName.replace(/\.[A-Za-z0-9]{2,5}$/, "").replace(/[^A-Za-z0-9 ._-]+/g, "-").replace(/^[-. ]+|[-. ]+$/g, "").slice(0, 80) || "resume";
    resume = { name: `${safe}.${ext}`, contentType: kind.type, base64Content: buf.toString("base64"), bytes: buf.length };
  }

  if (sales && !resume && !linkedin) return reply(req, { error: "Please add your LinkedIn profile or attach a resume" }, 400);

  const ref = newRef();
  // A filled hidden field means a bot. Answer as if it worked and drop it.
  if (clean(b.hp, 50)) return reply(req, { ok: true, ref });
  if ((await humanCheck(req, b.ts)) === "failed") {
    console.warn("[Godzilla SITE] job application turned away, captcha not passed:", JSON.stringify({ email, hasToken: !!b.ts }));
    return reply(req, { error: "We could not confirm that request. Please try again, or call 727-572-9999.", code: "captcha" }, 400);
  }
  // The review site sends test:true, which proves the connection end to end and sends nothing.
  if (b.test === true) return reply(req, { ok: true, ref: "TEST-" + ref.slice(2), test: true });
  if (tooMany(clientIp(req))) return reply(req, { error: "Too many requests. Please call 727-572-9999." }, 429);
  const list = sales ? SALES_NOTIFY : NOTIFY;
  if (!list.length) { console.error("[Godzilla SITE] job application: nobody to send it to"); return reply(req, { error: "We could not take that just now. Please call 727-572-9999." }, 502); }

  const row = (k: string, v: string) => `<tr><td style="padding:6px 14px 6px 0;color:#666;vertical-align:top;white-space:nowrap;">${k}</td><td style="padding:6px 0;color:#111;">${v}</td></tr>`;
  const body = `<div style="font-family:Arial,sans-serif;max-width:640px;font-size:15px;color:#111;">
    <h2 style="margin:0 0 6px;">${sales ? "Sales application from the website" : "Job application from the website"}</h2>
    <p style="margin:0 0 16px;color:#444;">${sales
      ? "Sent from the Careers pages of cndprinting.com. <b>Confidential:</b> the applicant was told we do not contact a current employer or references without their permission. Please do not forward this outside the people who are hiring. This is not a sales lead and is not in Godzilla."
      : "Sent from the About page of cndprinting.com. This is not a sales lead and is not in Godzilla."}</p>
    <table style="border-collapse:collapse;font-size:15px;">
      ${row("Position", esc(position))}
      ${row("Name", esc(name))}
      ${row("Email", `<a href="mailto:${esc(email)}">${esc(email)}</a>`)}
      ${phone ? row("Phone", esc(phone)) : ""}
      ${location ? row("Location", esc(location)) : ""}
      ${linkedin ? row("LinkedIn", `<a href="${esc(linkedin)}">${esc(linkedin)}</a>`) : sales ? row("LinkedIn", "Not given") : ""}
      ${row("Resume", resume ? `Attached (${esc(resume.name)}, ${Math.max(1, Math.round(resume.bytes / 1024))} KB)` : "Not attached")}
      ${message ? row("Message", esc(message).replace(/\r?\n/g, "<br>")) : ""}
      ${row("Reference", esc(ref))}
    </table>
    <p style="margin:18px 0 0;color:#444;">To answer, write to <a href="mailto:${esc(email)}">${esc(email)}</a>. Replying to this email does not reach the applicant.</p>
    ${page ? `<p style="margin:10px 0 0;color:#999;font-size:12px;">Sent from ${esc(page)}</p>` : ""}
  </div>`;

  // A way to check the form on the live site without filling three inboxes: an application whose
  // position starts with TEST goes to the first person on the list only, marked [TEST].
  const isTest = /^test\b/i.test(position);
  const sent = await sendEmail({
    from: list[0], to: isTest ? [list[0]] : list,
    subject: `${isTest ? "[TEST] " : ""}${sales ? "Sales application" : "Job application"}: ${position.slice(0, 80)} (${name.slice(0, 60)})`,
    body,
    attachments: resume ? [{ name: resume.name, contentType: resume.contentType, base64Content: resume.base64Content }] : undefined,
  });
  if (!sent.success) {
    console.error("[Godzilla SITE] job application could not be emailed:", sent.error, JSON.stringify({ ref, name, email, position, sales, resume: !!resume }));
    return reply(req, { error: "We could not take that just now. Please call 727-572-9999." }, 502);
  }
  return reply(req, { ok: true, ref });
}
