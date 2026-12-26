// Shared enum lists. The database CHECK constraints are built from these (see
// src/lib/server/db/schema.ts) and later forms can use the same lists, so a value is never
// accepted by the UI and rejected by the database or the other way around.
// Plain data with no imports: drizzle-kit loads the schema with relative imports only.

export const DISCIPLINES = ['outdoor', 'indoor'] as const;
export type Discipline = (typeof DISCIPLINES)[number];

/** Scope of a competition. 'international' is a tournament; 'district' and 'other' are local. */
export const COMPETITION_SCOPES = ['national', 'international', 'district', 'other'] as const;
export type CompetitionScope = (typeof COMPETITION_SCOPES)[number];

/** Age or gender group of a competition, in the vocabulary of the statistics. */
export const CLASS_GROUPS = [
	'O8',
	'O9',
	'O10',
	'O11',
	'O12',
	'O13',
	'O14',
	'O15',
	'O16',
	'O17',
	'O18',
	'Heren',
	'Dames',
	'Master'
] as const;
export type ClassGroup = (typeof CLASS_GROUPS)[number];

/** Scope of a match: the owner's sheet has a national and an international sheet. */
export const MATCH_SCOPES = ['national', 'international'] as const;
export type MatchScope = (typeof MATCH_SCOPES)[number];

/** Where a match row came from (provenance, see docs/IMPORT.md). */
export const MATCH_SOURCES = ['excel', 'refassist', 'refassist_pdf', 'manual'] as const;
export type MatchSource = (typeof MATCH_SOURCES)[number];

export const MATCH_ROLES = ['umpire', 'reserve', 'video', 'other'] as const;
export type MatchRole = (typeof MATCH_ROLES)[number];

export const MATCH_STATUSES = ['played', 'scheduled', 'cancelled'] as const;
export type MatchStatus = (typeof MATCH_STATUSES)[number];

/** Who gave a grade: self (Zelf), partner (Collega), coach, home team, away team. */
export const GRADE_SOURCES = [
	'self',
	'partner',
	'coach',
	'home_team',
	'away_team',
	'other'
] as const;
export type GradeSource = (typeof GRADE_SOURCES)[number];

/** Feedback form generation: items scored 1 to 3 (old) or 1 to 5 (new). See docs/FORMS.md. */
export const FORM_VERSIONS = ['v1_1to3', 'v2_1to5'] as const;
export type FormVersion = (typeof FORM_VERSIONS)[number];

export const TOURNAMENT_GRADE_SOURCES = ['tournament_committee', 'other'] as const;
export type TournamentGradeSource = (typeof TOURNAMENT_GRADE_SOURCES)[number];

export const ATTACHMENT_SOURCES = ['refassist_pdf', 'excel', 'manual', 'other'] as const;
export type AttachmentSource = (typeof ATTACHMENT_SOURCES)[number];

/** Why a match_revision row was written. A soft delete is 'delete', an undo is 'restore'. */
export const REVISION_REASONS = ['create', 'edit', 'delete', 'restore', 'import'] as const;
export type RevisionReason = (typeof REVISION_REASONS)[number];

/**
 * State of a login session. 'pending' means the password was accepted but the second factor (or
 * the TOTP enrolment) is still to come: it lives for minutes and opens nothing but the second
 * step. 'active' is the long-lived session that is only minted after TOTP (docs/decisions/0003).
 */
export const SESSION_STATES = ['pending', 'active'] as const;
export type SessionState = (typeof SESSION_STATES)[number];

/** Where an import run reads from. A match's own `source` has its own list (MATCH_SOURCES). */
export const IMPORT_SOURCES = ['excel', 'refassist', 'refassist_pdf'] as const;
export type ImportSource = (typeof IMPORT_SOURCES)[number];

/**
 * What a run reads when its source alone does not say it (import_run.format). A tournament report
 * is a PDF, so its source is 'refassist_pdf'; adding a source would rebuild import_run.
 */
export const IMPORT_FORMATS = ['tournament_report'] as const;
export type ImportFormat = (typeof IMPORT_FORMATS)[number];

/**
 * Life of an import run. 'previewed': parsed and stored, nothing written to the match tables yet.
 * 'applied': written (also set at once when there was nothing to write). 'discarded': the preview
 * was dropped. 'undone': an applied run was reverted (soft deletes and restores, nothing removed).
 */
export const IMPORT_RUN_STATUSES = ['previewed', 'applied', 'discarded', 'undone'] as const;
export type ImportRunStatus = (typeof IMPORT_RUN_STATUSES)[number];

/**
 * Status of one raw import row. 'pending': read fine, waits for the confirmation. 'duplicate': the
 * file or row was imported before. 'failed': unreadable or not a known form, with an error.
 * 'created' and 'updated': the run wrote a new match or changed an existing one. 'skipped': read
 * fine and left alone on purpose. 'undone': the run was reverted.
 */
export const IMPORT_ROW_STATUSES = [
	'pending',
	'duplicate',
	'failed',
	'created',
	'updated',
	'skipped',
	'undone'
] as const;
export type ImportRowStatus = (typeof IMPORT_ROW_STATUSES)[number];

/** Who a feedback entry typed by the owner came from. */
export const FEEDBACK_FROM = ['self', 'coach', 'colleague', 'team', 'other'] as const;
export type FeedbackFrom = (typeof FEEDBACK_FROM)[number];

/** What a typed feedback entry is. Only a tip can become a development point. */
export const FEEDBACK_TYPES = ['top', 'tip', 'remark'] as const;
export type FeedbackType = (typeof FEEDBACK_TYPES)[number];

/** Status of a development point; a tip without a status is not one. */
export const POINT_STATUSES = ['open', 'in_progress', 'done'] as const;
export type PointStatus = (typeof POINT_STATUSES)[number];
