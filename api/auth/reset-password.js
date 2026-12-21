const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
import { createClient } from '@supabase/supabase-js';


function getCookie(req, name) {
  const raw = req.headers.cookie || '';
  const match = raw.split(';').map(x => x.trim()).find(x => x.startsWith(name + '='));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

function json(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json(body);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return json(res, 405, { message: 'Method not allowed.' });
  }
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
    return json(res, 503, { message: 'Account service is not configured on the server.' });
  }

  let codeVerifier = null;
  try {
    // Exchange Supabase's one-time PKCE recovery code using the verifier
    // stored by the reset-email request. This keeps the project within
    // Vercel Hobby's serverless-function limit.
    if (req.body?.action === 'exchange') {
      const code = String(req.body?.code || '').trim();
      const verifier = getCookie(req, 'studypilot_pkce_verifier');
      if (!code) {
        return json(res, 401, { message: 'The reset email did not include a verification code. Request a fresh reset email.' });
      }
      if (!verifier) {
        return json(res, 401, { message: 'The recovery session cookie was not saved by the browser. Request a fresh reset email and open it in the same browser.' });
      }
      const recoveryStorage = {
        getItem: async key => key.endsWith('-code-verifier') ? verifier : null,
        setItem: async () => {},
        removeItem: async () => {}
      };
      const recoveryClient = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false, flowType: 'pkce', storage: recoveryStorage }
      });
      const { data, error } = await recoveryClient.auth.exchangeCodeForSession(code);
      if (error || !data?.session) {
        return json(res, 401, { message: 'This reset link could not be verified. Request a fresh reset email.' });
      }
      const base = 'Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=1800';
      res.setHeader('Set-Cookie', [
        `studypilot_access_token=${encodeURIComponent(data.session.access_token)}; ${base}`,
        `studypilot_refresh_token=${encodeURIComponent(data.session.refresh_token)}; ${base}`,
        'studypilot_pkce_verifier=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0'
      ]);
      return json(res, 200, { message: 'Reset link verified. You can now choose a new password.' });
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json(res, 400, { message: 'Enter a valid email address.' });
    }

    const storage = {
      getItem: async key => null,
      setItem: async (key, value) => { if (key.endsWith('-code-verifier')) codeVerifier = value; },
      removeItem: async () => {}
    };
    const sb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false, flowType: 'pkce', storage }
    });
    const { error } = await sb.auth.resetPasswordForEmail(email, {
      redirectTo: 'https://studypilot-flax.vercel.app/reset-password.html'
    });

    if (error) {
      const message = String(error.message || '').toLowerCase();
      if (error.status === 429 || /rate limit|too many requests/.test(message)) {
        return json(res, 429, { message: 'Too many reset requests. Wait a little and try again.' });
      }
      if (/email address not authorized|smtp|email provider|sending email/.test(message)) {
        return json(res, 503, { message: 'The email service is not ready to send password resets. Please try again later.' });
      }
      // Keep the response generic to avoid exposing whether an email is registered.
      return json(res, 200, { message: 'If an account exists for that email, a password reset email has been requested. Check Inbox and Spam.' });
    }

    if (codeVerifier) {
      res.setHeader('Set-Cookie', 'studypilot_pkce_verifier=' + encodeURIComponent(codeVerifier) + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600');
    }
    return json(res, 200, {
      message: 'If an account exists for that email, a password reset email has been requested. Check Inbox and Spam.'
    });
  } catch {
    return json(res, 503, { message: 'The account service is temporarily unavailable.' });
  }
}
