import { buildNotifications } from './rules.js';

const BATCH_SIZE = 200;
const MAX_BATCHES = 10;
// Saving one briefing can write several rows a moment apart. Waiting briefly
// turns them into one notification instead of a burst.
const GATHER_MS = 2000;

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Empties "PushOutbox". The database calls it whenever something is queued.
export function createPushQueue({ supabase, sender, wait = pause }) {
  let gathering = null;

  async function sendBatch() {
    const { data: events, error } = await supabase.rpc('claim_push_events', { p_limit: BATCH_SIZE });
    if (error) throw new Error(error.message);
    if (!events?.length) return false;
    events.sort((left, right) => Number(left.ID) - Number(right.ID));

    const { data: users, error: usersError } = await supabase
      .from('Users')
      .select('ID, Role, Department, Permissions');
    if (usersError) throw new Error(usersError.message);

    const result = await sender.sendToUsers(buildNotifications(events, users || []));
    // Nothing got through at all: the push services are unreachable, not the
    // devices. Leave the rows; claim_push_events() hands them out again later.
    if (result.failed > 0 && result.sent === 0) return false;
    const { error: deleteError } = await supabase
      .from('PushOutbox').delete().in('ID', events.map((event) => event.ID));
    if (deleteError) throw new Error(deleteError.message);
    return true;
  }

  async function sendAll() {
    for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
      if (!await sendBatch()) return;
    }
  }

  return {
    // Calls that arrive while one is still gathering are served by that one.
    drain() {
      gathering ??= wait(GATHER_MS).then(() => {
        gathering = null;
        return sendAll();
      });
      return gathering;
    },
  };
}
