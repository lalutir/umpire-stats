-- feedback_entry_revision is append-only, like match_revision (migration 0001): the same three
-- guards. If a later migration rebuilds this table, it must recreate its triggers.
CREATE TRIGGER "feedback_entry_revision_no_update" BEFORE UPDATE ON "feedback_entry_revision"
BEGIN
	SELECT RAISE(ABORT, 'feedback_entry_revision is append-only: UPDATE is not allowed');
END;
--> statement-breakpoint
CREATE TRIGGER "feedback_entry_revision_no_delete" BEFORE DELETE ON "feedback_entry_revision"
BEGIN
	SELECT RAISE(ABORT, 'feedback_entry_revision is append-only: DELETE is not allowed');
END;
--> statement-breakpoint
CREATE TRIGGER "feedback_entry_revision_no_replace" BEFORE INSERT ON "feedback_entry_revision"
WHEN EXISTS (
	SELECT 1 FROM "feedback_entry_revision"
	WHERE "id" = NEW."id"
		OR ("entry_id" = NEW."entry_id" AND "revision_no" = NEW."revision_no")
)
BEGIN
	SELECT RAISE(ABORT, 'feedback_entry_revision is append-only: an existing row cannot be replaced');
END;
