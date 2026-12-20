import { createHash, timingSafeEqual } from 'crypto';
import type { NextRequest } from 'next/server';
import { STAFF_SESSION_COOKIE, verifyStaffSession } from '@/lib/staffAuth';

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
  const cookieHeader = request.headers.get('cookie') || '';
  const cookie = cookieHeader.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${STAFF_SESSION_COOKIE}=`))?.slice(STAFF_SESSION_COOKIE.length + 1) || '';
  return Boolean(verifyStaffSession(cookie));
}
