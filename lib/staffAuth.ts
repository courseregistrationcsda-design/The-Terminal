import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';

export const STAFF_SESSION_COOKIE = 'terminal_session';
export const STAFF_CODE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type StaffIdentity = {
  staffId?: string;
  fullName: string;
  email: string;
  role: string;
};

type StaffSessionPayload = StaffIdentity & { last_activity: number };

function signingKey() {
  return process.env.TERMINAL_SESSION_SECRET || process.env.TERMINAL_LOGIN_PASSWORD || '';
}

export function hasStaffSessionSigningKey() {
  return Boolean(signingKey());
}

function base64url(value: string) {
  return Buffer.from(value).toString('base64url');
}

export function hashWeeklyStaffCode(staffId: string, code: string) {
  return createHash('sha256').update(`${staffId}:${code}`).digest('hex');
}

export function verifyWeeklyStaffCode(staffId: string, code: string, expectedHash: string) {
  const actual = Buffer.from(hashWeeklyStaffCode(staffId, code), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function generateWeeklyStaffCode() {
  return String(randomInt(100_000, 1_000_000));
}

export function verifyOwnerCode(code: string, expectedCode: string) {
  const actual = createHash('sha256').update(code).digest();
  const expected = createHash('sha256').update(expectedCode).digest();
  return timingSafeEqual(actual, expected);
}

export function createStaffSession(identity: StaffIdentity, now = Date.now()) {
  const key = signingKey();
  if (!key) throw new Error('A session signing secret is required.');
  const encodedPayload = base64url(JSON.stringify({ ...identity, last_activity: now } satisfies StaffSessionPayload));
  const signature = createHmac('sha256', key).update(encodedPayload).digest('base64url');
  return `${encodedPayload}.${signature}`;
}
