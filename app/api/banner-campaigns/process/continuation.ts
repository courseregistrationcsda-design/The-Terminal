import { after } from 'next/server';

export const MAX_HOPS = 25;

export function triggerContinuationIfNeeded(
  result: { hasMoreToday?: boolean; queuedCount?: number; remainingToday?: number },
  requestOrigin: string,
  campaignId?: string,
  currentHop = 0,
) {
  const secret = process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!result.hasMoreToday || !secret || currentHop >= MAX_HOPS) return;

  const localOrigin = (() => { try { const url = new URL(requestOrigin); return ['localhost', '127.0.0.1'].includes(url.hostname) ? url.origin : ''; } catch { return ''; } })();
  const configuredBase = process.env.NEXT_PUBLIC_SITE_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : localOrigin);
  if (!configuredBase) return;
  let baseUrl: URL;
  try {
    baseUrl = new URL(configuredBase);
    if (baseUrl.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(baseUrl.hostname)) return;
  } catch {
    return;
  }

  after(async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1500);
    try {
      await fetch(new URL('/api/banner-campaigns/process', baseUrl), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-banner-hop': String(currentHop + 1),
          'x-banner-internal-token': secret,
        },
        body: JSON.stringify(campaignId ? { campaignId } : {}),
        signal: controller.signal,
      });
    } catch {
      // The current slice is already saved; a later cron or registrar pulse can recover if chaining fails.
    } finally {
      clearTimeout(timeout);
    }
  });
}
