import { supabase } from '@/lib/supabase';

export const VAULT_SESSION_KEY = 'csda_vault_verified_session_v1';
export const VAULT_PROOF_TTL_MS = 15 * 60 * 1000;

export type VaultProof = {
  registrar_name: string;
  selfie_path: string;
  selfie_url: string;
};

export async function hasActiveVaultProof(submissionId: string, proof: Partial<VaultProof>): Promise<boolean> {
  const registrarName = typeof proof.registrar_name === 'string' ? proof.registrar_name.trim() : '';
  const selfiePath = typeof proof.selfie_path === 'string' ? proof.selfie_path.trim() : '';
  const selfieUrl = typeof proof.selfie_url === 'string' ? proof.selfie_url.trim() : '';
  if (!submissionId || registrarName.length < 2 || !/^audit-selfies\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.webp$/.test(selfiePath)) return false;
  let parsed: URL;
  try { parsed = new URL(selfieUrl); } catch { return false; }
  if (parsed.protocol !== 'https:' || !parsed.pathname.toLowerCase().endsWith('.webp')) return false;
  const expectedSuffix = `/storage/v1/object/public/payment-receipts/${selfiePath}`;
  if (!decodeURIComponent(parsed.pathname).endsWith(expectedSuffix)) return false;

  const cutoff = new Date(Date.now() - VAULT_PROOF_TTL_MS).toISOString();
  const { data, error } = await supabase.from('submission_vault_audits')
    .select('id')
    .eq('submission_id', submissionId)
    .eq('registrar_name', registrarName)
    .eq('selfie_path', selfiePath)
    .eq('selfie_url', selfieUrl)
    .in('action_type', ['VAULT_OPEN', 'VAULT_OPEN_SESSION'])
    .gte('accessed_at', cutoff)
    .limit(1)
    .maybeSingle();
  return !error && Boolean(data?.id);
}

export function proofFromSessionStorage(): VaultProof | null {
  try {
    const session = JSON.parse(window.sessionStorage.getItem(VAULT_SESSION_KEY) || 'null');
    if (!session || typeof session !== 'object' || Number(session.expiresAt) <= Date.now()) return null;
    return {
      registrar_name: String(session.registrarName || '').trim(),
      selfie_path: String(session.selfiePath || '').trim(),
      selfie_url: String(session.selfieUrl || '').trim(),
    };
  } catch { return null; }
}
