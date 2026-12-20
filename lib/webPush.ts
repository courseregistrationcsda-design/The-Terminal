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

export async function sendSubmissionPushAlert() {
  try {
    configureWebPush();
    const supabase = adminClient();
    const { data: subscriptions, error } = await supabase.from('terminal_push_subscriptions').select('id,endpoint,p256dh,auth');
    if (error) throw error;
    await Promise.all((subscriptions || []).map(async (row) => {
      try {
        await webpush.sendNotification({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, JSON.stringify({
          title: 'New CSDA intake',
          body: 'A new submission has arrived in The Terminal.',
          url: '/',
        }), { TTL: 60 * 60 * 12 });
      } catch (error: unknown) {
        const statusCode = typeof error === 'object' && error !== null && 'statusCode' in error ? Number(error.statusCode) : 0;
        if (statusCode === 404 || statusCode === 410) {
          const { error: deleteError } = await supabase.from('terminal_push_subscriptions').delete().eq('id', row.id);
          if (deleteError) console.error('[web-push] unable to prune expired subscription:', deleteError.message);
        } else {
          console.error('[web-push] delivery failed:', error);
        }
      }
    }));
  } catch (error) {
    console.error('[web-push] dispatch skipped:', error);
  }
}
