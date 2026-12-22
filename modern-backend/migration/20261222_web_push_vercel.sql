-- Web Push: tell the sender on Vercel as soon as something is queued.
-- Run after 20261222_web_push.sql. Needs the pg_net extension. Safe to run again.
--
-- pg_net sends the request after the change is committed and in the
-- background, so saving a briefing never waits for it. The request carries no
-- data: the sender reads the queue itself. If a request is lost, the rows stay
-- queued and go out with the next change or the next time someone opens the app.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION public.call_push_sender()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM net.http_post(
    url := 'https://dailyworks-nu.vercel.app/api/push/drain',
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- A notification must never be the reason a briefing cannot be saved.
  RAISE WARNING 'call_push_sender: %', SQLERRM;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS push_outbox_call_sender ON "PushOutbox";
CREATE TRIGGER push_outbox_call_sender
  AFTER INSERT ON "PushOutbox"
  FOR EACH STATEMENT EXECUTE FUNCTION public.call_push_sender();

COMMIT;

-- To remove it again:
-- DROP TRIGGER IF EXISTS push_outbox_call_sender ON "PushOutbox";
-- DROP FUNCTION IF EXISTS public.call_push_sender();
