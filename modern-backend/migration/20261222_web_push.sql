-- Web Push: notifications that arrive while the app is closed.
-- Run after 20261008_work_reports.sql. Safe to run again.
--
-- "PushSubscriptions" holds one row per browser/phone that pressed
-- "เปิดแจ้งเตือน". The endpoint is the key, so a device can only ever belong to
-- the person who used it last: signing in as someone else moves the row.
--
-- "PushOutbox" is the queue between the database and modern-backend. Triggers on
-- "Briefings" and "WorkReports" write to it, whichever way the change was made
-- (the app, an RPC or a script), and the backend empties it. If the backend is down the
-- rows wait, and anything older than a day is dropped instead of sent late.
--
-- Neither table is readable with the browser's anon key. Only the backend
-- (service_role) touches them.

BEGIN;

CREATE TABLE IF NOT EXISTS "PushSubscriptions" (
  "Endpoint" TEXT PRIMARY KEY CHECK (char_length("Endpoint") BETWEEN 1 AND 2048),
  "UserID" TEXT NOT NULL REFERENCES "Users"("ID") ON DELETE CASCADE,
  "P256dh" TEXT NOT NULL,
  "Auth" TEXT NOT NULL,
  "Device" TEXT NOT NULL DEFAULT '',
  "CreatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  "LastSeenAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON "PushSubscriptions"("UserID");

CREATE TABLE IF NOT EXISTS "PushOutbox" (
  "ID" BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "Kind" TEXT NOT NULL CHECK ("Kind" IN ('briefing', 'report')),
  "RefID" TEXT NOT NULL,
  "Event" JSONB NOT NULL,
  "Attempts" INTEGER NOT NULL DEFAULT 0,
  "ClaimedAt" TIMESTAMP WITH TIME ZONE,
  "CreatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE "PushSubscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PushOutbox" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "PushSubscriptions", "PushOutbox" FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "PushSubscriptions", "PushOutbox" TO service_role;

-- Records what changed, never the content: titles, details and scores stay out
-- of the queue because the text ends up on lock screens.
CREATE OR REPLACE FUNCTION public.queue_briefing_push()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_due_changed BOOLEAN := FALSE;
  v_edited BOOLEAN := FALSE;
  v_faulted BOOLEAN := FALSE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "PushSubscriptions") THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    v_due_changed := COALESCE(NEW."DueDate", '') <> COALESCE(OLD."DueDate", '');
    v_edited := (COALESCE(NEW."Title", ''), COALESCE(NEW."Detail", ''), COALESCE(NEW."CreatorNote", ''),
        COALESCE(NEW."StartDate", ''), COALESCE(NEW."Priority", ''), COALESCE(NEW."RefURL", ''), NEW."RefImages")
      IS DISTINCT FROM (COALESCE(OLD."Title", ''), COALESCE(OLD."Detail", ''), COALESCE(OLD."CreatorNote", ''),
        COALESCE(OLD."StartDate", ''), COALESCE(OLD."Priority", ''), COALESCE(OLD."RefURL", ''), OLD."RefImages");
    -- "ความผิดพลาด" and "ร้ายแรง" leave the status at ส่งตรวจ and only count up.
    v_faulted := NEW."RejectedCount" > OLD."RejectedCount" OR NEW."SevereErrorCount" > OLD."SevereErrorCount";
    IF NEW."Status" IS NOT DISTINCT FROM OLD."Status"
      AND NEW."Assignees" IS NOT DISTINCT FROM OLD."Assignees"
      AND NOT v_due_changed AND NOT v_edited AND NOT v_faulted THEN
      RETURN NULL;
    END IF;
  END IF;

  INSERT INTO "PushOutbox" ("Kind", "RefID", "Event")
  VALUES ('briefing', NEW."ID", jsonb_build_object(
    'op', TG_OP,
    'runningId', NEW."RunningID",
    'creatorId', NEW."CreatorID",
    'actorId', NEW."LastUpdatedBy",
    'status', NEW."Status",
    'assignees', COALESCE(NEW."Assignees", '[]'::jsonb),
    'oldStatus', CASE WHEN TG_OP = 'UPDATE' THEN OLD."Status" END,
    'oldAssignees', CASE WHEN TG_OP = 'UPDATE' THEN COALESCE(OLD."Assignees", '[]'::jsonb) ELSE '[]'::jsonb END,
    'dueChanged', v_due_changed,
    'edited', v_edited,
    'faulted', v_faulted
  ));
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- A notification must never be the reason a briefing cannot be saved.
  RAISE WARNING 'queue_briefing_push: %', SQLERRM;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.queue_report_push()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "PushSubscriptions") THEN
    INSERT INTO "PushOutbox" ("Kind", "RefID", "Event")
    VALUES ('report', NEW."ID"::TEXT, jsonb_build_object(
      'creatorId', NEW."CreatorID", 'department', NEW."Department", 'periodType', NEW."PeriodType"
    ));
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'queue_report_push: %', SQLERRM;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS briefing_push_outbox ON "Briefings";
CREATE TRIGGER briefing_push_outbox
  AFTER INSERT OR UPDATE ON "Briefings"
  FOR EACH ROW EXECUTE FUNCTION public.queue_briefing_push();

DROP TRIGGER IF EXISTS report_push_outbox ON "WorkReports";
CREATE TRIGGER report_push_outbox
  AFTER INSERT ON "WorkReports"
  FOR EACH ROW EXECUTE FUNCTION public.queue_report_push();

-- Hands the backend its next batch. SKIP LOCKED keeps two backend instances
-- from sending the same event; a batch whose backend died comes back after
-- five minutes, at most three times.
--
-- Do not REVOKE EXECUTE on these functions (supabase/postgres#2377).
-- claim_push_events() runs with the caller's own rights, so the locked tables
-- above already stop everyone else.
CREATE OR REPLACE FUNCTION public.claim_push_events(p_limit INTEGER DEFAULT 200)
RETURNS SETOF "PushOutbox"
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  DELETE FROM "PushOutbox" WHERE "CreatedAt" < now() - INTERVAL '24 hours' OR "Attempts" >= 3;
  RETURN QUERY
  UPDATE "PushOutbox" AS queued
  SET "ClaimedAt" = now(), "Attempts" = queued."Attempts" + 1
  WHERE queued."ID" IN (
    SELECT waiting."ID" FROM "PushOutbox" AS waiting
    WHERE waiting."ClaimedAt" IS NULL OR waiting."ClaimedAt" < now() - INTERVAL '5 minutes'
    ORDER BY waiting."ID"
    LIMIT LEAST(GREATEST(p_limit, 1), 500)
    FOR UPDATE SKIP LOCKED
  )
  RETURNING queued.*;
END;
$$;


COMMIT;

NOTIFY pgrst, 'reload schema';

-- To remove everything again:
-- DROP TRIGGER IF EXISTS briefing_push_outbox ON "Briefings";
-- DROP TRIGGER IF EXISTS report_push_outbox ON "WorkReports";
-- DROP FUNCTION IF EXISTS public.queue_briefing_push(), public.queue_report_push(), public.claim_push_events(INTEGER);
-- DROP TABLE IF EXISTS "PushOutbox", "PushSubscriptions";
