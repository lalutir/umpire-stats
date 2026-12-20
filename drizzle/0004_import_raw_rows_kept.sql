-- Raw import rows are kept forever (CLAUDE.md rule 1, docs/IMPORT.md): a run and its rows can never
-- be deleted, and what was read from the source (raw_json, its position and key) never changes.
-- Status, match_id, error and result_json do change (preview, apply, undo). Triggers per table:
--   BEFORE DELETE  rejects every delete
--   BEFORE INSERT  rejects an insert that would replace an existing row (INSERT OR REPLACE deletes
--                  the old row without firing the delete trigger)
--   BEFORE UPDATE OF <raw columns>  rejects a change of the raw columns (import_row only)
-- If a later migration rebuilds one of these tables, it must recreate its triggers.
CREATE TRIGGER "import_run_no_delete" BEFORE DELETE ON "import_run"
BEGIN
	SELECT RAISE(ABORT, 'import_run is kept forever: DELETE is not allowed');
END;
--> statement-breakpoint
CREATE TRIGGER "import_run_no_replace" BEFORE INSERT ON "import_run"
WHEN EXISTS (SELECT 1 FROM "import_run" WHERE "id" = NEW."id")
BEGIN
	SELECT RAISE(ABORT, 'import_run is kept forever: an existing row cannot be replaced');
END;
--> statement-breakpoint
CREATE TRIGGER "import_row_no_delete" BEFORE DELETE ON "import_row"
BEGIN
	SELECT RAISE(ABORT, 'import_row is kept forever: DELETE is not allowed');
END;
--> statement-breakpoint
CREATE TRIGGER "import_row_no_replace" BEFORE INSERT ON "import_row"
WHEN EXISTS (SELECT 1 FROM "import_row" WHERE "id" = NEW."id")
BEGIN
	SELECT RAISE(ABORT, 'import_row is kept forever: an existing row cannot be replaced');
END;
--> statement-breakpoint
CREATE TRIGGER "import_row_raw_immutable" BEFORE UPDATE OF "run_id", "sheet", "row_no", "source_key", "raw_json" ON "import_row"
WHEN NEW."run_id" IS NOT OLD."run_id"
	OR NEW."sheet" IS NOT OLD."sheet"
	OR NEW."row_no" IS NOT OLD."row_no"
	OR NEW."source_key" IS NOT OLD."source_key"
	OR NEW."raw_json" IS NOT OLD."raw_json"
BEGIN
	SELECT RAISE(ABORT, 'import_row is kept forever: the raw row cannot be changed');
END;
