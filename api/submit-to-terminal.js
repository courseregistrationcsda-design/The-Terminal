const { submitToTerminal } = require('../lib/terminal');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  let hostname = 'unavailable';
  if (process.env.TERMINAL_CATCH_URL) {
    try {
      hostname = new URL(process.env.TERMINAL_CATCH_URL).hostname;
    } catch {
      hostname = 'invalid-url';
    }
  }
  console.log(`[submit-to-terminal] Target hostname: ${hostname}`);

  try {
    const result = await submitToTerminal(req.body);
    console.log(`[submit-to-terminal] Upstream HTTP status: ${result.status}`);
    return res.status(result.status).json(result.body || { ok: result.status >= 200 && result.status < 300 });
  } catch (error) {
    console.error('[submit-to-terminal] Upstream request failed:', error);
    return res.status(502).json({ ok: false, error: 'Unable to reach terminal catch endpoint' });
  }
};
