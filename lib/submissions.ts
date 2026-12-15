/**
 * Normalize partner-app payloads into the stable submissions columns only.
 * App-specific fields (including partner naming variants) stay in raw_payload,
 * so a new source field cannot cause a Postgres "unknown column" insert error.
 */
export function normalizeSubmission(payload: Record<string, any>) {
  const appId = String(payload.app_id || payload.app_source || 'unknown').trim().toLowerCase() || 'unknown';
  const registrarNotes = payload.registrar_notes ?? payload.notes ?? null;
  const rawPayload = payload.raw_payload && typeof payload.raw_payload === 'object' && !Array.isArray(payload.raw_payload)
    ? { ...payload, ...payload.raw_payload }
    : payload;

  return {
    app_id: appId,
    is_read: false,
    status: payload.status || 'New',
    registrar_notes: registrarNotes,
    raw_payload: rawPayload,
  };
}
