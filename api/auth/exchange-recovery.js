import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;

function readCookie(req, name) {
  const cookies = String(req.headers.cookie || '').split(';');
  const item = cookies.map(x => x.trim()).find(x => x.startsWith(name + '='));
  return item ? decodeURIComponent(item.slice(name.length + 1)) : null;
}

function sendJson(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json(body);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { message: 'Method not allowed.' });
  }
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
    return sendJson(res, 503, { message: 'Account service is not configured.' });
  }

  const code = String(req.body?.code || '').trim();
  const verifier = readCookie(req, 'studypilot_pkce_verifier');
  if (!code || !verifier) {
    return sendJson(res, 401, { message: 'This reset link is invalid or has expired. Request a new reset email.' });
  }

  try {
    const storage = {
      getItem: async key => key.endsWith('-code-verifier') ? verifier : null,
      setItem: async () => {},
      removeItem: async () => {}
    };
    const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
        flowType: 'pkce',
        storage
      }
    });

    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error || !data?.session) {
      return sendJson(res, 401, {
        message: 'This reset link could not be verified. Request a fresh reset email.'
      });
    }

    const base = 'Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=1800';
    res.setHeader('Set-Cookie', [
      `studypilot_access_token=${encodeURIComponent(data.session.access_token)}; ${base}`,
      `studypilot_refresh_token=${encodeURIComponent(data.session.refresh_token)}; ${base}`,
      'studypilot_pkce_verifier=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0'
    ]);
    return sendJson(res, 200, { message: 'Reset link verified. You can now choose a new password.' });
  } catch {
    return sendJson(res, 503, { message: 'Could not verify the reset link. Please try again.' });
  }
}
