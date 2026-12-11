import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

// AES-256-GCM for credit-app secrets (SSNs, account numbers, tax ID) and uploaded files.
// Key: CREDIT_APP_KEY, 32 random bytes in base64. Losing the key means the saved numbers
// can't be read back, so it is kept in Vercel and in the local .env.
function key(): Buffer {
  const k = Buffer.from(process.env.CREDIT_APP_KEY || "", "base64");
  if (k.length !== 32) throw new Error("CREDIT_APP_KEY is missing or not 32 bytes");
  return k;
}

export const cryptoReady = () => { try { key(); return true; } catch { return false; } };

/** Encrypt bytes -> base64 of [12-byte IV | 16-byte tag | ciphertext]. */
export function seal(data: Buffer): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}

export function open(sealed: string): Buffer {
  const b = Buffer.from(sealed, "base64");
  const d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]);
}

export const sealJson = (v: unknown) => seal(Buffer.from(JSON.stringify(v), "utf8"));
export const openJson = <T = any>(s: string | null | undefined): T | null => (s ? JSON.parse(open(s).toString("utf8")) : null);

/** Unguessable link token for the customer. */
export const newCreditToken = () => randomBytes(24).toString("base64url");
