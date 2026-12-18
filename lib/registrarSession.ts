import { createHmac, timingSafeEqual } from 'node:crypto';

export const REGISTRAR_SESSION_COOKIE = 'terminal_session';
export const REGISTRAR_SESSION_IDLE_MS = 15 * 60 * 1000;
export const SESSION_TIMEOUT_MESSAGE = 'Session locked after 15 minutes of inactivity. Enter your password to continue.';
type SessionPayload = { last_activity: number };

function signingKey() { return process.env.TERMINAL_SESSION_SECRET || process.env.TERMINAL_LOGIN_PASSWORD || ''; }
function encode(value: string) { return Buffer.from(value).toString('base64url'); }
function sign(payload: string) { return createHmac('sha256', signingKey()).update(payload).digest('base64url'); }

export function createRegistrarSession(now = Date.now()) {
  const payload = encode(JSON.stringify({ last_activity: now } satisfies SessionPayload));
  return `${payload}.${sign(payload)}`;
}

export function verifyRegistrarSession(token: string, now = Date.now()): SessionPayload | null {
  const [payload, suppliedSignature, extra] = token.split('.');
  if (!payload || !suppliedSignature || extra !== undefined || !signingKey()) return null;
  const expectedSignature = Buffer.from(sign(payload));
  const actualSignature = Buffer.from(suppliedSignature);
  if (expectedSignature.length !== actualSignature.length || !timingSafeEqual(expectedSignature, actualSignature)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as SessionPayload;
    if (!Number.isSafeInteger(parsed.last_activity) || parsed.last_activity > now + 30_000 || now - parsed.last_activity > REGISTRAR_SESSION_IDLE_MS) return null;
    return parsed;
  } catch { return null; }
}
