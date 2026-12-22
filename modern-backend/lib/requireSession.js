const { verifySession } = require('./aiSecurity');

// Checks the signed login token and loads the account fresh on every request,
// so a deleted user stops working at once.
function createRequireSession({ supabase, env }) {
  return async function requireSession(req, res, next) {
    if (!supabase || !env.AI_SESSION_SECRET) {
      return res.status(503).json({ status: 'error', code: 'ai_not_configured' });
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
      if (error || !user) return res.status(401).json({ status: 'error', code: 'session_required' });
      req.aiUser = user;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = { createRequireSession };
