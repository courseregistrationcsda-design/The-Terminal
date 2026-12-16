import { createHash, timingSafeEqual } from 'crypto';
import type { NextRequest } from 'next/server';

export function isAuthorizedRegistrarRequest(
  request: Request | NextRequest,
  options: { allowCron?: boolean } = {},
): boolean {
  if (options.allowCron) {
    const secret = process.env.CRON_SECRET;
    const authorization = request.headers.get('authorization') || '';
    if (secret && authorization.startsWith('Bearer ')) {
      const supplied = authorization.slice(7);
      const expectedDigest = createHash('sha256').update(secret).digest();
      const suppliedDigest = createHash('sha256').update(supplied).digest();
      if (timingSafeEqual(expectedDigest, suppliedDigest) && supplied === secret) return true;
    }
  }
  const expected = process.env.TERMINAL_LOGIN_PASSWORD;
  if (!expected) return false;
  const cookieHeader = request.headers.get('cookie') || '';
  const cookie = cookieHeader.split(';').map((part) => part.trim()).find((part) => part.startsWith('terminal_session='))?.slice('terminal_session='.length) || '';
  const expectedCookie = createHash('sha256').update(expected).digest('hex');
  const suppliedCookie = Buffer.from(cookie);
  const expectedBytes = Buffer.from(expectedCookie);
  return suppliedCookie.length === expectedBytes.length && timingSafeEqual(expectedBytes, suppliedCookie);
}
