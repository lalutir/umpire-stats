-- Append-only tables: audit_log and match_revision are written once and never changed.
-- Three triggers per table (see docs/decisions/0005-database-conventions.md):
--   BEFORE UPDATE  rejects every update (also INSERT ... ON CONFLICT DO UPDATE)
--   BEFORE DELETE  rejects every delete
--   BEFORE INSERT  rejects an insert that would replace an existing row. INSERT OR REPLACE
--                  deletes the old row without firing the delete trigger, so it needs its own guard.
-- If a later migration rebuilds one of these tables, it must recreate its triggers.
CREATE TRIGGER "audit_log_no_update" BEFORE UPDATE ON "audit_log"
BEGIN
	SELECT RAISE(ABORT, 'audit_log is append-only: UPDATE is not allowed');
END;
--> statement-breakpoint
CREATE TRIGGER "audit_log_no_delete" BEFORE DELETE ON "audit_log"
BEGIN
	SELECT RAISE(ABORT, 'audit_log is append-only: DELETE is not allowed');
END;
--> statement-breakpoint
CREATE TRIGGER "audit_log_no_replace" BEFORE INSERT ON "audit_log"
WHEN EXISTS (SELECT 1 FROM "audit_log" WHERE "id" = NEW."id")
BEGIN
	SELECT RAISE(ABORT, 'audit_log is append-only: an existing row cannot be replaced');
END;
--> statement-breakpoint
CREATE TRIGGER "match_revision_no_update" BEFORE UPDATE ON "match_revision"
BEGIN
	SELECT RAISE(ABORT, 'match_revision is append-only: UPDATE is not allowed');
END;
--> statement-breakpoint
CREATE TRIGGER "match_revision_no_delete" BEFORE DELETE ON "match_revision"
BEGIN
	SELECT RAISE(ABORT, 'match_revision is append-only: DELETE is not allowed');
END;
--> statement-breakpoint
CREATE TRIGGER "match_revision_no_replace" BEFORE INSERT ON "match_revision"
WHEN EXISTS (
	SELECT 1 FROM "match_revision"
	WHERE "id" = NEW."id"
		OR ("match_id" = NEW."match_id" AND "revision_no" = NEW."revision_no")
)
BEGIN
	SELECT RAISE(ABORT, 'match_revision is append-only: an existing row cannot be replaced');
END;
