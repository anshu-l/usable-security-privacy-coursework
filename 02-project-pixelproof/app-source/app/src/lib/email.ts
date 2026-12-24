// Client-side mirror of the server's address rules (server/app/core/otp.py
// normalise_email). The server decides; this only catches typos before a code
// is requested, so the user is not rate-limited for a misspelled address.
import { EMAIL_DOMAIN } from '@/config';

const LOCAL_RE = /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/;

/** Lower-cased address, or null when the server would refuse it. */
export function normaliseEmail(raw: string, domain: string = EMAIL_DOMAIN): string | null {
  const email = raw.trim();
  // ASCII check before lower-casing, as on the server.
  if (!/^[\x21-\x7e]+$/.test(email)) return null;
  const lower = email.toLowerCase();
  if (lower.length > 254) return null;
  const parts = lower.split('@');
  if (parts.length !== 2) return null;
  const [local, host] = parts;
  if (local.length < 1 || local.length > 64 || !LOCAL_RE.test(local)) return null;
  return host === domain.toLowerCase() ? lower : null;
}

/** The hint the server stores: first letter and the domain ("k***@iiitd.ac.in"). */
export function emailHint(email: string): string {
  const at = email.indexOf('@');
  return at < 1 ? email : `${email[0]}***${email.slice(at)}`;
}
