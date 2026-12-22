const crypto = require('crypto');

const TTL_SECONDS = 24 * 60 * 60;
const SEND_TIMEOUT_MS = 15000;
const CONCURRENCY = 20;
// The push service answers these when the app was removed, notifications were
// blocked or the subscription was cancelled. It will never work again.
const GONE_STATUSES = new Set([404, 410]);

// While a phone is offline the push service keeps only the newest message per
// topic, so it does not wake up to every status a briefing went through.
function topicFor(tag) {
  return crypto.createHash('sha256').update(String(tag)).digest('base64url').slice(0, 32);
}

function createPushSender({ supabase, env = process.env, loadWebPush = () => import('web-push') }) {
  const vapidDetails = {
    subject: env.VAPID_SUBJECT || 'https://dailyworks-nu.vercel.app',
    publicKey: env.VAPID_PUBLIC_KEY || '',
    privateKey: env.VAPID_PRIVATE_KEY || '',
  };
  const configured = Boolean(supabase && vapidDetails.publicKey && vapidDetails.privateKey);

  async function sendOne(webPush, row, notification) {
    try {
      await webPush.sendNotification(
        { endpoint: row.Endpoint, keys: { p256dh: row.P256dh, auth: row.Auth } },
        JSON.stringify(notification),
        { vapidDetails, TTL: TTL_SECONDS, urgency: 'high', topic: topicFor(notification.tag), timeout: SEND_TIMEOUT_MS },
      );
      return 'sent';
    } catch (error) {
      if (GONE_STATUSES.has(error?.statusCode)) return 'gone';
      // Never log the endpoint: whoever holds it can cancel that device.
      console.error('Push failed:', error?.statusCode || error?.code || '', error?.body || error?.message || '');
      return 'failed';
    }
  }

  // jobs: [{ row, notification }]. Dead devices are removed on the way.
  async function send(jobs) {
    const result = { sent: 0, gone: 0, failed: 0 };
    if (!configured || jobs.length === 0) return result;
    const webPush = await loadWebPush();
    const goneEndpoints = new Set();
    for (let start = 0; start < jobs.length; start += CONCURRENCY) {
      const batch = jobs.slice(start, start + CONCURRENCY);
      const outcomes = await Promise.all(batch.map(job => sendOne(webPush, job.row, job.notification)));
      outcomes.forEach((outcome, index) => {
        result[outcome] += 1;
        if (outcome === 'gone') goneEndpoints.add(batch[index].row.Endpoint);
      });
    }
    // One at a time: endpoints are long, and a list of them outgrows a URL.
    for (const endpoint of goneEndpoints) {
      await supabase.from('PushSubscriptions').delete().eq('Endpoint', endpoint);
    }
    return result;
  }

  // notifications: Map<userId, notification[]> from buildNotifications().
  async function sendToUsers(notifications) {
    if (!configured || notifications.size === 0) return { sent: 0, gone: 0, failed: 0 };
    const { data: rows, error } = await supabase
      .from('PushSubscriptions')
      .select('Endpoint, UserID, P256dh, Auth');
    if (error) throw new Error(error.message);
    const jobs = (rows || []).flatMap(row => (notifications.get(String(row.UserID)) || [])
      .map(notification => ({ row, notification })));
    return send(jobs);
  }

  return { configured, publicKey: vapidDetails.publicKey, send, sendToUsers };
}

module.exports = { createPushSender, topicFor };
