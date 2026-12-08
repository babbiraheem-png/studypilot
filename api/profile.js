const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
import { createClient } from '@supabase/supabase-js';

function getCookie(req, name) {
  const raw = req.headers.cookie || '';
  const match = raw.split(';').map(x => x.trim()).find(x => x.startsWith(name + '='));
  if (!match) return null;
  try { return decodeURIComponent(match.slice(name.length + 1)); } catch { return null; }
}

function json(res, status, body) {
  res.setHeader('Cache-Control', 'private, no-store');
  return res.status(status).json(body);
}

export default async function handler(req, res) {
  if (req.method !== 'PATCH') {
    res.setHeader('Allow', 'PATCH');
    return json(res, 405, { message: 'Method not allowed.' });
  }
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
    return json(res, 503, { message: 'Account service is not configured.' });
  }

  const accessToken = getCookie(req, 'studypilot_access_token');
  if (!accessToken) return json(res, 401, { message: 'Please log in again.' });

  const classLevel = String(req.body?.class_level || '');
  if (!/^(6|7|8|9|10|11|12)$/.test(classLevel)) {
    return json(res, 400, { message: 'Choose a class from 6 to 12.' });
  }

  try {
    const sb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${accessToken}` } }
    });
    const { data: userData, error: userError } = await sb.auth.getUser(accessToken);
    if (userError || !userData?.user) return json(res, 401, { message: 'Your session expired. Please log in again.' });

    const { data, error } = await sb.from('profiles')
      .update({ class_level: Number(classLevel), updated_at: new Date().toISOString() })
      .eq('id', userData.user.id)
      .select('id, class_level, board, full_name')
      .maybeSingle();

    if (error || !data) return json(res, 500, { message: 'Your class could not be saved. Please try again.' });
    return json(res, 200, { saved: true, class_level: data.class_level });
  } catch {
    return json(res, 503, { message: 'Account service is temporarily unavailable.' });
  }
}
