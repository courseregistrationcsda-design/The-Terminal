import { createClient } from '@supabase/supabase-js';
export const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://example.supabase.co', process.env.SUPABASE_SERVICE_ROLE_KEY || 'missing-service-role-key', { auth: { persistSession: false } });
