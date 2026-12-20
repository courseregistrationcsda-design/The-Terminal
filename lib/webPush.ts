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
    const { data: subscriptions, error } = await supabase.from('terminal_push_subscriptions')
      .select('id,endpoint,p256dh,auth,actor_id,actor_role,actor_session_version');
    if (error) throw error;
    const rows = subscriptions || [];
    const staffIds = [...new Set(rows.filter(row => row.actor_role !== 'Owner' && row.actor_id).map(row => String(row.actor_id)))];
    const { data: staffRows, error: staffError } = staffIds.length
      ? await supabase.from('terminal_staff').select('id,is_active,session_version').in('id', staffIds)
      : { data: [], error: null };
    if (staffError) throw staffError;
    const activeStaff = new Map((staffRows || []).map(row => [String(row.id), row]));
    await Promise.all(rows.map(async (row) => {
      const staff = row.actor_role === 'Owner' ? null : activeStaff.get(String(row.actor_id || ''));
      if (row.actor_role !== 'Owner' && (!staff || staff.is_active !== true || Number(staff.session_version) !== Number(row.actor_session_version))) {
        const { error: deleteError } = await supabase.from('terminal_push_subscriptions').delete()
          .eq('id', row.id).eq('p256dh', row.p256dh).eq('auth', row.auth);
        if (deleteError) console.error('[web-push] unable to prune revoked subscription:', deleteError.message);
        return;
      }
      if (!isTrustedPushEndpoint(row.endpoint)) {
        console.error('[web-push] refusing an untrusted push endpoint.');
        return;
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
          const { error: deleteError } = await supabase.from('terminal_push_subscriptions').delete()
            .eq('id', row.id).eq('p256dh', row.p256dh).eq('auth', row.auth);
          if (deleteError) console.error('[web-push] unable to prune expired subscription:', deleteError.message);
        } else {
          console.error('[web-push] delivery failed:', deliveryError);
        }
      }
    }));
  } catch (error) {
    console.error('[web-push] dispatch skipped:', error);
  }
}
