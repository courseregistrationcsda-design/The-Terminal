import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { supabase } from '@/lib/supabase';

export const STAFF_SESSION_COOKIE = 'terminal_session';
export const STAFF_CODE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type StaffIdentity = {
  staffId?: string;
  fullName: string;
  email: string;
  role: string;
  sessionVersion?: number;
};

type StaffSessionPayload = StaffIdentity & { last_activity: number };
const STAFF_SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;

function signingKey() {
  return process.env.TERMINAL_SESSION_SECRET || process.env.TERMINAL_LOGIN_PASSWORD || '';
}

export function hasStaffSessionSigningKey() {
  return Boolean(signingKey());
}

function base64url(value: string) {
  return Buffer.from(value).toString('base64url');
}

function weeklyOtpHashKey() {
  const key = process.env.TERMINAL_SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('A stable OTP hashing secret is required.');
  return key;
}

export function hashWeeklyStaffCode(staffId: string, code: string) {
  return createHmac('sha256', weeklyOtpHashKey()).update(`${staffId}:${code}`).digest('hex');
}

export function verifyWeeklyStaffCode(staffId: string, code: string, expectedHash: string) {
  const expected = Buffer.from(expectedHash, 'hex');
  const hmac = Buffer.from(hashWeeklyStaffCode(staffId, code), 'hex');
  // Temporary rolling-deployment compatibility: expire naturally with the existing OTP TTL.
  const legacy = createHash('sha256').update(`${staffId}:${code}`).digest();
  const hmacMatches = hmac.length === expected.length && timingSafeEqual(hmac, expected);
  const legacyMatches = legacy.length === expected.length && timingSafeEqual(legacy, expected);
  return hmacMatches || legacyMatches;
}

export function generateWeeklyStaffCode(isForbidden?: (candidate: string) => boolean) {
  const ownerCode = process.env.TERMINAL_OWNER_CODE?.trim();
  for (let attempt = 0; attempt < 10_000; attempt += 1) {
    const candidate = String(randomInt(100_000, 1_000_000));
    if (candidate === ownerCode || isForbidden?.(candidate)) continue;
    return candidate;
  }
  throw new Error('Unable to generate a unique weekly access code.');
}

export function verifyOwnerCode(code: string, expectedCode: string) {
  const actual = createHash('sha256').update(code).digest();
  const expected = createHash('sha256').update(expectedCode).digest();
  return timingSafeEqual(actual, expected);
}

export function verifyStaffSession(token: string, now = Date.now()): StaffSessionPayload | null {
  const key = signingKey();
  const [encodedPayload, suppliedSignature, extra] = token.split('.');
    if (!key || !encodedPayload || !suppliedSignature || extra !== undefined) return null;
  const expectedSignature = createHmac('sha256', key).update(encodedPayload).digest();
  let actualSignature: Buffer;
  try { actualSignature = Buffer.from(suppliedSignature, 'base64url'); } catch { return null; }
  if (actualSignature.length !== expectedSignature.length || !timingSafeEqual(actualSignature, expectedSignature)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as StaffSessionPayload;
    if (typeof payload.fullName !== 'string' || typeof payload.email !== 'string' || typeof payload.role !== 'string') return null;
    if (!Number.isSafeInteger(payload.last_activity) || payload.last_activity > now + 30_000 || now - payload.last_activity > STAFF_SESSION_MAX_AGE_MS) return null;
    if (payload.staffId !== undefined && typeof payload.staffId !== 'string') return null;
    if (payload.sessionVersion !== undefined && (!Number.isSafeInteger(payload.sessionVersion) || payload.sessionVersion < 1)) return null;
    return payload;
  } catch { return null; }
}

export async function verifyActiveSession(request: NextRequest) {
  const session = verifyStaffSession(request.cookies.get(STAFF_SESSION_COOKIE)?.value || '');
  if (!session) return { session: null, status: 401 as const };
  if (session.role !== 'Owner') {
    if (!session.staffId || !Number.isSafeInteger(session.sessionVersion) || Number(session.sessionVersion) < 1) {
      return { session: null, status: 401 as const };
    }
    const { data: staff, error } = await supabase.from('terminal_staff').select('is_active,session_version').eq('id', session.staffId).maybeSingle();
    if (error) return { session: null, status: 503 as const };
    if (!staff || staff.is_active !== true || Number(staff.session_version) !== Number(session.sessionVersion)) {
      return { session: null, status: 401 as const };
    }
  }
  return { session, status: 200 as const };
}

export function createStaffSession(identity: StaffIdentity, now = Date.now()) {
  const key = signingKey();
  if (!key) throw new Error('A session signing secret is required.');
  const encodedPayload = base64url(JSON.stringify({ ...identity, last_activity: now } satisfies StaffSessionPayload));
  const signature = createHmac('sha256', key).update(encodedPayload).digest('base64url');
  return `${encodedPayload}.${signature}`;
}
