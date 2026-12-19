// Shared enum lists. The database CHECK constraints are built from these (see
// src/lib/server/db/schema.ts) and later forms can use the same lists, so a value is never
// accepted by the UI and rejected by the database or the other way around.
// Plain data with no imports: drizzle-kit loads the schema with relative imports only.

export const DISCIPLINES = ['outdoor', 'indoor'] as const;
export type Discipline = (typeof DISCIPLINES)[number];

/** Scope of a competition. 'international' is a tournament; 'district' and 'other' are local. */
export const COMPETITION_SCOPES = ['national', 'international', 'district', 'other'] as const;
export type CompetitionScope = (typeof COMPETITION_SCOPES)[number];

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
