export const VAULT_SESSION_KEY = 'csda_vault_verified_session_v1';

export type VaultProof = {
  registrar_name: string;
  selfie_path: string;
  selfie_url: string;
};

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
