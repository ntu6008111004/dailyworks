import { createClient } from '@supabase/supabase-js';
import { createPushHandler } from './handler.js';
import { createPushQueue } from './queue.js';
import { createPushSender } from './sender.js';

// Without its settings it answers "push_not_configured" and the rest of the
// website is unaffected.
export function createPushFunction(env) {
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const supabase = url && env.SUPABASE_SERVICE_ROLE_KEY
    ? createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
    : null;
  const sender = createPushSender({ supabase, env });
  return createPushHandler({ supabase, sender, queue: createPushQueue({ supabase, sender }), env });
}
