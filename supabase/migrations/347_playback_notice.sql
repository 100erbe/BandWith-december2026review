-- ============================================================================
-- 347: "You run playback", in the words of the app
-- ----------------------------------------------------------------------------
-- Review of 2.0, December 2026, point 16. The app now says Playback where it
-- said Stage manager (Regia, Cabina, Régie, Regie, Cabine in the other
-- languages, as it already did). The notice to the member an admin names (257)
-- still said "You're the stage manager for ...", in the six languages: a role
-- they no longer find anywhere in the app.
--
-- Only the title's words change: who is told, when, the body and the data
-- (kind: stage_manager) are the same. Notices already sent keep theirs.
-- Additive, idempotent. Needs 257, 259, 341. Run one of them again: run 347 again.
--
-- To take it off:
-- @undo
-- BEGIN;
-- DO $u$
-- DECLARE
--   r record;
--   v_def text := pg_get_functiondef('public.bw_trg_stage_manager_notify()'::regprocedure);
-- BEGIN
--   FOR r IN SELECT * FROM public.bw_347_lines() LOOP
--     v_def := replace(v_def, r.now, r.was);
--   END LOOP;
--   EXECUTE v_def;
-- END
-- $u$;
-- DROP FUNCTION IF EXISTS public.bw_347_lines();
-- COMMIT;
-- @end
-- Test: supabase/tests/playback_notice.pglite.mjs
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.bw_347_lines()
RETURNS TABLE (was text, now text)
LANGUAGE sql IMMUTABLE SET search_path TO 'public'
AS $f$
  VALUES
    ($a$'Sei lo stage manager di ' || v_title$a$, $b$'La regia è tua: ' || v_title$b$),
    ($a$'Eres el stage manager de ' || v_title$a$, $b$'Llevas la cabina: ' || v_title$b$),
    ($a$'Tu es le régisseur de ' || v_title$a$, $b$'Tu as la régie : ' || v_title$b$),
    ($a$'Du bist Stage Manager für ' || v_title$a$, $b$'Du hast die Regie: ' || v_title$b$),
    ($a$'Você é o stage manager de ' || v_title$a$, $b$'A cabine é sua: ' || v_title$b$),
    ($a$'You''re the stage manager for ' || v_title$a$, $b$'You run playback: ' || v_title$b$);
$f$;
REVOKE ALL ON FUNCTION public.bw_347_lines() FROM PUBLIC, anon, authenticated;

DO $do$
DECLARE
  r record;
  v_was text := pg_get_functiondef('public.bw_trg_stage_manager_notify()'::regprocedure);
  v_def text := v_was;
BEGIN
  FOR r IN SELECT * FROM public.bw_347_lines() LOOP
    CONTINUE WHEN strpos(v_def, r.now) > 0;
    IF (length(v_def) - length(replace(v_def, r.was, ''))) / length(r.was) <> 1 THEN
      RAISE EXCEPTION '347: bw_trg_stage_manager_notify is not as expected (%)', r.was;
    END IF;
    v_def := replace(v_def, r.was, r.now);
  END LOOP;
  IF v_def <> v_was THEN EXECUTE v_def; END IF;
END
$do$;

COMMIT;
