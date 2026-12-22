const { buildNotifications } = require('./pushRules');

const BATCH_SIZE = 200;
const RETRY_AFTER_ERROR_MS = 60 * 1000;

// Empties "PushOutbox" every few seconds. Polling (instead of a Realtime
// subscription) means nothing is lost while the backend restarts.
function createPushWorker({ supabase, sender, intervalMs = 5000, now = Date.now }) {
  let timer = null;
  let running = false;
  let pausedUntil = 0;
  let lastError = '';

  async function processBatch() {
    const { data: events, error } = await supabase.rpc('claim_push_events', { p_limit: BATCH_SIZE });
    if (error) throw new Error(error.message);
    if (!events?.length) return null;
    events.sort((left, right) => Number(left.ID) - Number(right.ID));

    const { data: users, error: usersError } = await supabase
      .from('Users')
      .select('ID, Role, Department, Permissions');
    if (usersError) throw new Error(usersError.message);

    const result = await sender.sendToUsers(buildNotifications(events, users || []));
    // Nothing got through at all: the internet is down, not the devices. Leave
    // the rows; claim_push_events() hands them out again in five minutes.
    if (result.failed > 0 && result.sent === 0) return result;
    const { error: deleteError } = await supabase
      .from('PushOutbox').delete().in('ID', events.map(event => event.ID));
    if (deleteError) throw new Error(deleteError.message);
    return result;
  }

  async function tick() {
    if (running || now() < pausedUntil) return null;
    running = true;
    let result = null;
    try {
      result = await processBatch();
      if (lastError) console.log('Push worker: working again');
      lastError = '';
    } catch (error) {
      // Say it once, not every five seconds for as long as the problem lasts.
      if (error.message !== lastError) console.error('Push worker:', error.message);
      lastError = error.message;
      pausedUntil = now() + RETRY_AFTER_ERROR_MS;
    }
    running = false;
    return result;
  }

  return {
    tick,
    start() {
      if (timer) return;
      timer = setInterval(tick, intervalMs);
      timer.unref();
    },
    stop() {
      clearInterval(timer);
      timer = null;
    },
  };
}

module.exports = { createPushWorker };
