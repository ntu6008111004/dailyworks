const { verifySession } = require('./aiSecurity');

// Checks the signed login token and loads the account fresh on every request,
// so a deleted user stops working at once. Used by /api/ai and /api/push.
// databaseErrorCode: set it to answer 503 when the account cannot be looked up,
// so the app does not tell people to sign in again because the database is down.
// /api/ai keeps its original 401.
function createRequireSession({ supabase, env, notConfiguredCode = 'ai_not_configured', databaseErrorCode = '' }) {
  return async function requireSession(req, res, next) {
    if (!supabase || !env.AI_SESSION_SECRET) {
      return res.status(503).json({ status: 'error', code: notConfiguredCode });
    }
    const authorization = req.get('authorization') || '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    const session = verifySession(token, env.AI_SESSION_SECRET);
    if (!session) return res.status(401).json({ status: 'error', code: 'session_required' });

    try {
      const { data: user, error } = await supabase
        .from('Users')
        .select('ID, Username, Name, Role, Department')
        .eq('ID', session.sub)
        .maybeSingle();
      if (error && databaseErrorCode) return res.status(503).json({ status: 'error', code: databaseErrorCode });
      if (error || !user) return res.status(401).json({ status: 'error', code: 'session_required' });
      req.aiUser = user;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = { createRequireSession };
