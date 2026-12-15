async function submitToTerminal(payload) {
  const missing = [];
  if (!process.env.TERMINAL_CATCH_URL) missing.push('TERMINAL_CATCH_URL');
  if (!process.env.TERMINAL_INGEST_KEY) missing.push('TERMINAL_INGEST_KEY');

  if (missing.length) {
    for (const variable of missing) console.error(`[submit-to-terminal] Missing environment variable: ${variable}`);
    return {
      status: 500,
      body: { ok: false, error: 'Missing TERMINAL_CATCH_URL or TERMINAL_INGEST_KEY' },
    };
  }

  const upstream = await fetch(process.env.TERMINAL_CATCH_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-terminal-key': process.env.TERMINAL_INGEST_KEY,
    },
    body: JSON.stringify(payload),
  });

  return { status: upstream.status, body: await upstream.json().catch(() => null) };
}

module.exports = { submitToTerminal };
