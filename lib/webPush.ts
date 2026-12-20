import 'server-only';
import * as webpush from 'web-push';
import { createClient } from '@supabase/supabase-js';

function adminClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Push subscription storage is not configured.');
  return createClient(url, key, { auth: { persistSession: false } });
}

function configureWebPush() {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (!publicKey || !privateKey || !subject) throw new Error('Web Push VAPID configuration is incomplete.');
  webpush.setVapidDetails(subject, publicKey, privateKey);
}

export function getPublicVapidKey() {
  return process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '';
}

export function isTrustedPushEndpoint(endpoint: string) {
  try {
    const url = new URL(endpoint);
    const host = url.hostname.toLowerCase();
    const trustedHost = host === 'fcm.googleapis.com'
      || host === 'updates.push.services.mozilla.com'
      || host.endsWith('.push.services.mozilla.com')
      || host === 'web.push.apple.com'
      || host.endsWith('.notify.windows.com');
    return url.protocol === 'https:' && url.port === '' && !url.username && !url.password && trustedHost;
  } catch { return false; }
}

export async function sendSubmissionPushAlert() {
  try {
    configureWebPush();
    const supabase = adminClient();
    const rows: Array<{ id: string; endpoint: string; p256dh: string; auth: string; actor_id: string | null; actor_email: string; actor_role: string; actor_session_version: number | null }> = [];
    const pageSize = 500;
    let afterId = '';
    while (true) {
      let query = supabase.from('terminal_push_subscriptions').select('id,endpoint,p256dh,auth,actor_id,actor_email,actor_role,actor_session_version').order('id', { ascending: true }).limit(pageSize);
      if (afterId) query = query.gt('id', afterId);
      const { data: subscriptions, error } = await query;
      if (error) throw error;
      if (!subscriptions?.length) break;
      rows.push(...subscriptions);
      afterId = String(subscriptions[subscriptions.length - 1].id);
      if (subscriptions.length < pageSize) break;
    }
    const removeUnchangedRow = async (row: (typeof rows)[number]) => {
      let query = supabase.from('terminal_push_subscriptions').delete().eq('id', row.id)
        .eq('p256dh', row.p256dh).eq('auth', row.auth).eq('actor_email', row.actor_email);
      query = row.actor_session_version === null
        ? query.is('actor_session_version', null)
        : query.eq('actor_session_version', row.actor_session_version);
      const { error: deleteError } = await query;
      if (deleteError) console.error('[web-push] unable to prune stale subscription:', deleteError.message);
    };
    await Promise.all(rows.map(async (row) => {
      if (!isTrustedPushEndpoint(row.endpoint)) {
        console.error('[web-push] refusing an untrusted push endpoint.');
        return;
      }
      let currentQuery = supabase.from('terminal_push_subscriptions').select('id').eq('id', row.id)
        .eq('endpoint', row.endpoint).eq('p256dh', row.p256dh).eq('auth', row.auth)
        .eq('actor_email', row.actor_email).eq('actor_role', row.actor_role);
      currentQuery = row.actor_session_version === null
        ? currentQuery.is('actor_session_version', null)
        : currentQuery.eq('actor_session_version', row.actor_session_version);
      const { data: currentSubscription, error: subscriptionError } = await currentQuery.maybeSingle();
      if (subscriptionError) {
        console.error('[web-push] unable to recheck subscription immediately before send:', subscriptionError.message);
        return;
      }
      if (!currentSubscription) return;
      if (row.actor_role !== 'Owner') {
        const { data: staff, error: staffError } = row.actor_id
          ? await supabase.from('terminal_staff').select('is_active,session_version').eq('id', row.actor_id).maybeSingle()
          : { data: null, error: null };
        if (staffError) {
          console.error('[web-push] unable to verify staff subscription immediately before send:', staffError.message);
          return;
        }
        if (!staff || staff.is_active !== true || Number(staff.session_version) !== Number(row.actor_session_version)) {
          await removeUnchangedRow(row);
          return;
        }
      }
      try {
        await webpush.sendNotification({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, JSON.stringify({
          title: 'New CSDA intake',
          body: 'A new submission has arrived in The Terminal.',
          url: '/',
        }), { TTL: 60 * 60 * 12 });
      } catch (deliveryError: unknown) {
        const statusCode = typeof deliveryError === 'object' && deliveryError !== null && 'statusCode' in deliveryError ? Number(deliveryError.statusCode) : 0;
        if (statusCode === 404 || statusCode === 410) {
          await removeUnchangedRow(row);
        } else {
          console.error('[web-push] delivery failed:', deliveryError);
        }
      }
    }));
  } catch (error) {
    console.error('[web-push] dispatch skipped:', error);
  }
}
