// Drizzle schema, the entry point of drizzle-kit (see drizzle.config.ts and docs/DATA-MODEL.md).
// Conventions are recorded in docs/decisions/0005-database-conventions.md. In short:
//
// - UUID v7 text primary keys, created in code (not by SQLite) so ids can be made client-side.
// - Every table has id, created_at, updated_at, deleted_at (ISO 8601 UTC text). Rows are never
//   physically deleted: a delete sets deleted_at.
// - Enums, ranges and shapes are CHECK constraints (see checks.ts). Changing a CHECK or a foreign
//   key later means a table rebuild in SQLite, so get them right here.
// - Foreign keys are ON DELETE RESTRICT, never CASCADE.
// - A grade that was not given is an absent match_grade row, never 0.
//
// Relative imports only: drizzle-kit loads this file itself and cannot resolve $lib.

import { sql } from 'drizzle-orm';
import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import {
	ATTACHMENT_SOURCES,
	COMPETITION_SCOPES,
	DISCIPLINES,
	FEEDBACK_FROM,
	FEEDBACK_TYPES,
	FORM_VERSIONS,
	GRADE_SOURCES,
	IMPORT_ROW_STATUSES,
	IMPORT_RUN_STATUSES,
	IMPORT_SOURCES,
	MATCH_ROLES,
	MATCH_SCOPES,
	MATCH_SOURCES,
	MATCH_STATUSES,
	POINT_STATUSES,
	REVISION_REASONS,
	SESSION_STATES,
	TOURNAMENT_GRADE_SOURCES
} from '../../enums';
import { FEEDBACK_ITEMS } from '../../feedback-items';
import { uuidv7 } from '../../uuid';
import {
	checkOf,
	hexDigest,
	inList,
	intAtLeast,
	isoDate,
	isoUtc,
	jsonArrayOrObject,
	jsonObject,
	nullOrInList,
	nullableHexDigest,
	nullableIsoDate,
	nullableIsoUtc,
	numberAtLeast,
	numberBetween,
	timestampsCheck,
	whereExternalIdSet,
	whereLive
} from './checks';

// ISO 8601 UTC with milliseconds, e.g. 2026-09-12T13:05:09.123Z. The repository passes its own
// (injectable) clock; this default covers plain SQL inserts.
const nowUtc = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

/** The four columns every table has. A function: each table needs its own column builders. */
function baseColumns() {
	return {
		id: text('id')
			.primaryKey()
			.notNull()
			.$defaultFn(() => uuidv7()),
		createdAt: text('created_at').notNull().default(nowUtc),
		updatedAt: text('updated_at').notNull().default(nowUtc),
		deletedAt: text('deleted_at')
	};
}

const restrict = { onDelete: 'restrict' } as const;

export const season = sqliteTable(
	'season',
	{
		...baseColumns(),
		/** '2026-2027'. The sheet writes 2026/2027; the importer normalises. */
		label: text('label').notNull(),
		startDate: text('start_date'),
		endDate: text('end_date')
	},
	(t) => [
		timestampsCheck('season'),
		checkOf('season_label_format', `("label" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9][0-9][0-9]')`),
		checkOf('season_dates_valid', nullableIsoDate('start_date'), nullableIsoDate('end_date')),
		checkOf(
			'season_dates_ordered',
			`("start_date" IS NULL OR "end_date" IS NULL OR "start_date" <= "end_date")`
		),
		uniqueIndex('season_label_unique').on(t.label)
	]
);

export const competition = sqliteTable(
	'competition',
	{
		...baseColumns(),
		name: text('name').notNull(),
		scope: text('scope').notNull(),
		discipline: text('discipline'),
		/** Nullable: a tournament can span seasons. */
		seasonId: text('season_id').references(() => season.id, restrict),
		externalRef: text('external_ref'),
		notes: text('notes'),
		/** Free text such as 'Topklasse'. Validated in code, not by a CHECK (docs/decisions/0008). */
		level: text('level'),
		/** One of CLASS_GROUPS, validated in code. */
		classGroup: text('class_group'),
		/** An archived competition is no longer suggested; its matches still count everywhere. */
		archivedAt: text('archived_at')
	},
	(t) => [
		timestampsCheck('competition'),
		checkOf('competition_scope_valid', inList('scope', COMPETITION_SCOPES)),
		checkOf('competition_discipline_valid', nullOrInList('discipline', DISCIPLINES)),
		index('competition_season_id_idx').on(t.seasonId)
	]
);

export const team = sqliteTable(
	'team',
	{
		...baseColumns(),
		/** Exact RefAssist team name, e.g. 'Klein Zwitserland JO14-1'. */
		name: text('name').notNull(),
		clubName: text('club_name'),
		teamCode: text('team_code'),
		/** For international sides. */
		country: text('country'),
		externalRef: text('external_ref'),
		/** The team this soft deleted duplicate was merged into. No foreign key: it would need a rebuild. */
		mergedIntoId: text('merged_into_id')
	},
	(t) => [timestampsCheck('team'), index('team_name_idx').on(t.name)]
);

export const teamAlias = sqliteTable(
	'team_alias',
	{
		...baseColumns(),
		teamId: text('team_id')
			.notNull()
			.references(() => team.id, restrict),
		alias: text('alias').notNull()
	},
	(t) => [
		timestampsCheck('team_alias'),
		uniqueIndex('team_alias_team_alias_live').on(t.teamId, t.alias).where(whereLive)
	]
);

export const venue = sqliteTable(
	'venue',
	{
		...baseColumns(),
		name: text('name').notNull(),
		city: text('city'),
		country: text('country'),
		distanceKmFromHome: real('distance_km_from_home'),
		externalRef: text('external_ref'),
		/** As team.merged_into_id. */
		mergedIntoId: text('merged_into_id')
	},
	() => [
		timestampsCheck('venue'),
		checkOf('venue_distance_valid', numberAtLeast('distance_km_from_home', 0, { nullable: true }))
	]
);

/** Another spelling of a venue's name, such as the name of a venue merged into it. */
export const venueAlias = sqliteTable(
	'venue_alias',
	{
		...baseColumns(),
		venueId: text('venue_id')
			.notNull()
			.references(() => venue.id, restrict),
		alias: text('alias').notNull()
	},
	(t) => [
		timestampsCheck('venue_alias'),
		uniqueIndex('venue_alias_venue_alias_live').on(t.venueId, t.alias).where(whereLive)
	]
);

export const person = sqliteTable(
	'person',
	{
		...baseColumns(),
		displayName: text('display_name').notNull(),
		/** Lower-cased, whitespace-collapsed name for matching. Not unique: a merge tool follows. */
		normalizedName: text('normalized_name').notNull(),
		notes: text('notes')
	},
	(t) => [timestampsCheck('person'), index('person_normalized_name_idx').on(t.normalizedName)]
);

/** Metadata of an original file (RefAssist PDF, spreadsheet). The bytes live on the data volume. */
export const attachment = sqliteTable(
	'attachment',
	{
		...baseColumns(),
		sha256: text('sha256').notNull(),
		filename: text('filename').notNull(),
		mime: text('mime').notNull(),
		sizeBytes: integer('size_bytes').notNull(),
		storedPath: text('stored_path').notNull(),
		source: text('source').notNull()
	},
	(t) => [
		timestampsCheck('attachment'),
		checkOf(
			'attachment_sha256_format',
			`(typeof("sha256") = 'text' AND length("sha256") = 64 AND "sha256" NOT GLOB '*[^0-9a-f]*')`
		),
		checkOf('attachment_size_valid', intAtLeast('size_bytes', 0)),
		checkOf('attachment_source_valid', inList('source', ATTACHMENT_SOURCES)),
		uniqueIndex('attachment_sha256_live').on(t.sha256).where(whereLive)
	]
);

/**
 * A tournament the owner officiated at; matches point at it (docs/decisions/0016). competition_id
 * is set for an international tournament and is how its existing grade and note are found: they are
 * read through this link, never copied.
 */
export const tournament = sqliteTable(
	'tournament',
	{
		...baseColumns(),
		name: text('name').notNull(),
		seasonId: text('season_id')
			.notNull()
			.references(() => season.id, restrict),
		discipline: text('discipline'),
		scope: text('scope').notNull(),
		venueId: text('venue_id').references(() => venue.id, restrict),
		competitionId: text('competition_id').references(() => competition.id, restrict)
	},
	(t) => [
		timestampsCheck('tournament'),
		checkOf('tournament_name_present', `(length("name") > 0)`),
		checkOf('tournament_discipline_valid', nullOrInList('discipline', DISCIPLINES)),
		checkOf('tournament_scope_valid', inList('scope', COMPETITION_SCOPES)),
		uniqueIndex('tournament_competition_season_live')
			.on(t.competitionId, t.seasonId)
			.where(whereLive),
		index('tournament_season_id_idx').on(t.seasonId)
	]
);

export const tournamentDay = sqliteTable(
	'tournament_day',
	{
		...baseColumns(),
		tournamentId: text('tournament_id')
			.notNull()
			.references(() => tournament.id, restrict),
		dayDate: text('day_date').notNull()
	},
	(t) => [
		timestampsCheck('tournament_day'),
		checkOf('tournament_day_date_valid', isoDate('day_date')),
		uniqueIndex('tournament_day_date_live').on(t.tournamentId, t.dayDate).where(whereLive)
	]
);

/** The note of one day. A change keeps the old row as deleted, like tournament_note. */
export const tournamentDayNote = sqliteTable(
	'tournament_day_note',
	{
		...baseColumns(),
		tournamentDayId: text('tournament_day_id')
			.notNull()
			.references(() => tournamentDay.id, restrict),
		body: text('body').notNull()
	},
	(t) => [
		timestampsCheck('tournament_day_note'),
		checkOf('tournament_day_note_body_present', `(length("body") > 0)`),
		uniqueIndex('tournament_day_note_day_live').on(t.tournamentDayId).where(whereLive)
	]
);

export const match = sqliteTable(
	'match',
	{
		...baseColumns(),
		seasonId: text('season_id')
			.notNull()
			.references(() => season.id, restrict),
		scope: text('scope').notNull(),
		/** The '#' column of the sheet. Not unique (two international rows are numbered 2). */
		seqInSeason: integer('seq_in_season'),
		/** Null until known: the sheet mixes outdoor and indoor without a marker. */
		discipline: text('discipline'),
		/** Local Europe/Amsterdam calendar date, YYYY-MM-DD. */
		matchDate: text('match_date'),
		/** Kick-off as an ISO 8601 UTC instant. */
		kickoffAt: text('kickoff_at'),
		competitionId: text('competition_id').references(() => competition.id, restrict),
		category: text('category'),
		homeTeamId: text('home_team_id').references(() => team.id, restrict),
		awayTeamId: text('away_team_id').references(() => team.id, restrict),
		homeCountry: text('home_country'),
		awayCountry: text('away_country'),
		venueId: text('venue_id').references(() => venue.id, restrict),
		hallOrPitch: text('hall_or_pitch'),
		classLabel: text('class_label'),
		poule: text('poule'),
		/** 'Collega2': the other umpire. */
		partnerId: text('partner_id').references(() => person.id, restrict),
		role: text('role').notNull().default('umpire'),
		/** Cards: NULL is unknown, 0 is none. Unknown is not zero. */
		cardsGreen: integer('cards_green'),
		cardsYellow: integer('cards_yellow'),
		cardsRed: integer('cards_red'),
		homeScore: integer('home_score'),
		awayScore: integer('away_score'),
		feeCents: integer('fee_cents'),
		travelKm: real('travel_km'),
		travelCostCents: integer('travel_cost_cents'),
		status: text('status').notNull().default('played'),
		notes: text('notes'),
		source: text('source').notNull().default('manual'),
		externalId: text('external_id'),
		/** The sheet's 'Cijfer' as imported, for verification only. */
		legacyOverallGrade: real('legacy_overall_grade'),
		/** Round of a cup or championship ('Ronde 4'); NULL for a league match or when unknown. */
		round: text('round'),
		/**
		 * The tournament and day the match was part of. The foreign keys only say the rows exist;
		 * db/tournament-link.ts keeps the day, date and season consistent on every write.
		 */
		tournamentId: text('tournament_id').references(() => tournament.id, restrict),
		tournamentDayId: text('tournament_day_id').references(() => tournamentDay.id, restrict)
	},
	(t) => [
		timestampsCheck('match'),
		checkOf('match_scope_valid', inList('scope', MATCH_SCOPES)),
		checkOf('match_discipline_valid', nullOrInList('discipline', DISCIPLINES)),
		checkOf('match_role_valid', inList('role', MATCH_ROLES)),
		checkOf('match_status_valid', inList('status', MATCH_STATUSES)),
		checkOf('match_source_valid', inList('source', MATCH_SOURCES)),
		checkOf('match_date_valid', nullableIsoDate('match_date')),
		checkOf('match_kickoff_valid', nullableIsoUtc('kickoff_at')),
		checkOf('match_seq_valid', intAtLeast('seq_in_season', 1, { nullable: true })),
		checkOf(
			'match_cards_valid',
			intAtLeast('cards_green', 0, { nullable: true }),
			intAtLeast('cards_yellow', 0, { nullable: true }),
			intAtLeast('cards_red', 0, { nullable: true })
		),
		checkOf(
			'match_scores_valid',
			intAtLeast('home_score', 0, { nullable: true }),
			intAtLeast('away_score', 0, { nullable: true })
		),
		checkOf(
			'match_money_travel_valid',
			intAtLeast('fee_cents', 0, { nullable: true }),
			intAtLeast('travel_cost_cents', 0, { nullable: true }),
			numberAtLeast('travel_km', 0, { nullable: true })
		),
		checkOf(
			'match_legacy_grade_valid',
			numberBetween('legacy_overall_grade', 1, 10, { nullable: true })
		),
		// A source row is imported once, also after a soft delete (the row can be restored).
		uniqueIndex('match_source_external_id_unique')
			.on(t.source, t.externalId)
			.where(whereExternalIdSet),
		index('match_season_id_idx').on(t.seasonId),
		index('match_match_date_idx').on(t.matchDate),
		index('match_competition_id_idx').on(t.competitionId),
		index('match_partner_id_idx').on(t.partnerId),
		index('match_tournament_id_idx').on(t.tournamentId),
		index('match_tournament_day_id_idx').on(t.tournamentDayId)
	]
);

/** One row per grade source per match. A grade that was not given is an absent row. */
export const matchGrade = sqliteTable(
	'match_grade',
	{
		...baseColumns(),
		matchId: text('match_id')
			.notNull()
			.references(() => match.id, restrict),
		source: text('source').notNull(),
		/** The grade on the 1 to 10 scale. Always present on a row; never 0. */
		score10: real('score_10').notNull(),
		formVersion: text('form_version'),
		/** JSON array (e.g. [3,4,4,3]) or object keyed by item code, when the items are known. */
		itemScoresJson: text('item_scores_json'),
		/** Form points, e.g. 16 of 20. Both set or both NULL. */
		rawTotal: real('raw_total'),
		rawMax: real('raw_max'),
		note: text('note'),
		submittedAt: text('submitted_at'),
		authorName: text('author_name'),
		/** The original PDF, when there is one. */
		attachmentId: text('attachment_id').references(() => attachment.id, restrict)
	},
	(t) => [
		timestampsCheck('match_grade'),
		checkOf('match_grade_source_valid', inList('source', GRADE_SOURCES)),
		checkOf('match_grade_score_10_range', numberBetween('score_10', 1, 10)),
		checkOf('match_grade_form_version_valid', nullOrInList('form_version', FORM_VERSIONS)),
		checkOf(
			'match_grade_item_scores_json_valid',
			jsonArrayOrObject('item_scores_json', { nullable: true })
		),
		checkOf(
			'match_grade_raw_valid',
			`(("raw_total" IS NULL AND "raw_max" IS NULL) OR (typeof("raw_total") IN ('real', 'integer') AND typeof("raw_max") IN ('real', 'integer') AND "raw_max" > 0 AND "raw_total" >= 0 AND "raw_total" <= "raw_max"))`
		),
		checkOf('match_grade_submitted_at_valid', nullableIsoUtc('submitted_at')),
		uniqueIndex('match_grade_match_source_live').on(t.matchId, t.source).where(whereLive),
		index('match_grade_match_id_idx').on(t.matchId)
	]
);

/** International tournaments get one grade per tournament and season, not one per match. */
export const tournamentGrade = sqliteTable(
	'tournament_grade',
	{
		...baseColumns(),
		competitionId: text('competition_id')
			.notNull()
			.references(() => competition.id, restrict),
		seasonId: text('season_id')
			.notNull()
			.references(() => season.id, restrict),
		source: text('source').notNull().default('tournament_committee'),
		score10: real('score_10').notNull(),
		note: text('note')
	},
	(t) => [
		timestampsCheck('tournament_grade'),
		checkOf('tournament_grade_source_valid', inList('source', TOURNAMENT_GRADE_SOURCES)),
		checkOf('tournament_grade_score_10_range', numberBetween('score_10', 1, 10)),
		uniqueIndex('tournament_grade_competition_season_source_live')
			.on(t.competitionId, t.seasonId, t.source)
			.where(whereLive),
		index('tournament_grade_season_id_idx').on(t.seasonId)
	]
);

/**
 * The free-text feedback note of one grade source of a match, with or without a grade. An empty
 * body is a note the owner cleared. edited_at is set when the text was last changed by hand: an
 * import never replaces such a note without asking. match_grade.note is what was there before this
 * table and is no longer written or read, except from old revision snapshots.
 */
export const matchNote = sqliteTable(
	'match_note',
	{
		...baseColumns(),
		matchId: text('match_id')
			.notNull()
			.references(() => match.id, restrict),
		source: text('source').notNull(),
		body: text('body').notNull(),
		authorName: text('author_name'),
		/** When the author wrote it (the form's submission time), when known. */
		authoredAt: text('authored_at'),
		editedAt: text('edited_at')
	},
	(t) => [
		timestampsCheck('match_note'),
		checkOf('match_note_source_valid', inList('source', GRADE_SOURCES)),
		checkOf('match_note_authored_at_valid', nullableIsoUtc('authored_at')),
		checkOf('match_note_edited_at_valid', nullableIsoUtc('edited_at')),
		uniqueIndex('match_note_match_source_live').on(t.matchId, t.source).where(whereLive),
		index('match_note_match_id_idx').on(t.matchId)
	]
);

/**
 * The note of an international tournament and season, with or without a grade. Changing or clearing
 * it soft deletes the row, so earlier texts stay.
 */
export const tournamentNote = sqliteTable(
	'tournament_note',
	{
		...baseColumns(),
		competitionId: text('competition_id')
			.notNull()
			.references(() => competition.id, restrict),
		seasonId: text('season_id')
			.notNull()
			.references(() => season.id, restrict),
		body: text('body').notNull()
	},
	(t) => [
		timestampsCheck('tournament_note'),
		checkOf('tournament_note_body_present', `(length("body") > 0)`),
		uniqueIndex('tournament_note_competition_season_live')
			.on(t.competitionId, t.seasonId)
			.where(whereLive),
		index('tournament_note_season_id_idx').on(t.seasonId)
	]
);

/**
 * Full snapshot of a match and its grades after every change. Immutable: triggers reject UPDATE,
 * DELETE and replacing INSERTs (migration 0001). created_at is the time of the change.
 */
export const matchRevision = sqliteTable(
	'match_revision',
	{
		...baseColumns(),
		matchId: text('match_id')
			.notNull()
			.references(() => match.id, restrict),
		/** 1, 2, 3... per match. */
		revisionNo: integer('revision_no').notNull(),
		/** { version, match, grades } as JSON, see src/lib/server/db/revisions.ts. */
		snapshotJson: text('snapshot_json').notNull(),
		/** The user id once there is a user table; no foreign key until then. */
		changedBy: text('changed_by'),
		reason: text('reason').notNull()
	},
	(t) => [
		timestampsCheck('match_revision'),
		checkOf('match_revision_no_valid', intAtLeast('revision_no', 1)),
		checkOf('match_revision_snapshot_valid', jsonObject('snapshot_json')),
		checkOf('match_revision_reason_valid', inList('reason', REVISION_REASONS)),
		uniqueIndex('match_revision_match_revision_no_unique').on(t.matchId, t.revisionNo)
	]
);

/**
 * Feedback the owner typed in by hand: a top, a tip or a remark, without a grade
 * (docs/decisions/0015). A tip with a point_status is a development point.
 */
export const feedbackEntry = sqliteTable(
	'feedback_entry',
	{
		...baseColumns(),
		/** The date of the feedback, YYYY-MM-DD; it need not be the date of the match. */
		entryDate: text('entry_date').notNull(),
		fromKind: text('from_kind').notNull(),
		fromName: text('from_name'),
		type: text('type').notNull(),
		/** One of the five items of the feedback forms, or NULL. */
		item: text('item'),
		matchId: text('match_id').references(() => match.id, restrict),
		text: text('text').notNull(),
		pointStatus: text('point_status')
	},
	(t) => [
		timestampsCheck('feedback_entry'),
		checkOf('feedback_entry_date_valid', isoDate('entry_date')),
		checkOf('feedback_entry_from_valid', inList('from_kind', FEEDBACK_FROM)),
		checkOf('feedback_entry_type_valid', inList('type', FEEDBACK_TYPES)),
		checkOf('feedback_entry_item_valid', nullOrInList('item', FEEDBACK_ITEMS.coach)),
		checkOf(
			'feedback_entry_text_not_blank',
			`(typeof("text") = 'text' AND length(trim("text", char(9, 10, 13, 32))) > 0)`
		),
		checkOf('feedback_entry_status_valid', nullOrInList('point_status', POINT_STATUSES)),
		checkOf('feedback_entry_status_only_tip', `("point_status" IS NULL OR "type" = 'tip')`),
		index('feedback_entry_entry_date_idx').on(t.entryDate),
		index('feedback_entry_match_id_idx').on(t.matchId)
	]
);

/**
 * Full snapshot of a feedback entry after every change. Immutable: triggers reject UPDATE, DELETE
 * and replacing INSERTs (migration 0008). created_at is the time of the change.
 */
export const feedbackEntryRevision = sqliteTable(
	'feedback_entry_revision',
	{
		...baseColumns(),
		entryId: text('entry_id')
			.notNull()
			.references(() => feedbackEntry.id, restrict),
		/** 1, 2, 3... per entry. */
		revisionNo: integer('revision_no').notNull(),
		/** { version, entry } as JSON, see src/lib/server/db/revisions.ts. */
		snapshotJson: text('snapshot_json').notNull(),
		changedBy: text('changed_by'),
		reason: text('reason').notNull()
	},
	(t) => [
		timestampsCheck('feedback_entry_revision'),
		checkOf('feedback_entry_revision_no_valid', intAtLeast('revision_no', 1)),
		checkOf('feedback_entry_revision_snapshot_valid', jsonObject('snapshot_json')),
		checkOf('feedback_entry_revision_reason_valid', inList('reason', REVISION_REASONS)),
		uniqueIndex('feedback_entry_revision_entry_revision_no_unique').on(t.entryId, t.revisionNo)
	]
);

/** Append-only log of logins, imports, exports and settings changes (written by later steps). */
export const auditLog = sqliteTable(
	'audit_log',
	{
		...baseColumns(),
		/** The user id once there is a user table; no foreign key until then. */
		userId: text('user_id'),
		action: text('action').notNull(),
		entity: text('entity'),
		entityId: text('entity_id'),
		detailJson: text('detail_json'),
		ipHash: text('ip_hash')
	},
	(t) => [
		timestampsCheck('audit_log'),
		checkOf('audit_log_detail_json_valid', jsonArrayOrObject('detail_json', { nullable: true })),
		index('audit_log_entity_idx').on(t.entity, t.entityId),
		index('audit_log_created_at_idx').on(t.createdAt)
	]
);

/**
 * The owner account(s). Created by the command line only (src/lib/server/auth/cli.ts); there is no
 * sign-up route. The password hash is argon2id; the TOTP secret is AES-256-GCM ciphertext keyed
 * from APP_SECRET (docs/decisions/0003-auth.md). A user is never physically deleted.
 */
export const user = sqliteTable(
	'user',
	{
		...baseColumns(),
		/** Trimmed and lower-cased before it is stored and before it is looked up. */
		email: text('email').notNull(),
		passwordHash: text('password_hash').notNull(),
		/** 'v1:' + base64url(iv + ciphertext + tag). NULL until enrolment starts. */
		totpSecretEncrypted: text('totp_secret_encrypted'),
		/** 0 until the first TOTP code is confirmed, then 1. Enrolment is mandatory. */
		totpEnabled: integer('totp_enabled').notNull().default(0),
		/** Time step (unix seconds / 30) of the last accepted code: replay protection. */
		totpLastStep: integer('totp_last_step'),
		lastLoginAt: text('last_login_at')
	},
	(t) => [
		timestampsCheck('user'),
		checkOf(
			'user_email_valid',
			`(typeof("email") = 'text' AND "email" = lower(trim("email")) AND length("email") BETWEEN 3 AND 254 AND instr("email", '@') > 1)`
		),
		checkOf(
			'user_password_hash_argon2id',
			`(typeof("password_hash") = 'text' AND "password_hash" GLOB '$argon2id$*')`
		),
		checkOf(
			'user_totp_secret_valid',
			`("totp_secret_encrypted" IS NULL OR typeof("totp_secret_encrypted") = 'text')`
		),
		checkOf(
			'user_totp_enabled_valid',
			`(typeof("totp_enabled") = 'integer' AND "totp_enabled" IN (0, 1))`,
			// Enabled without a stored secret would be a user nobody can log in as.
			`("totp_enabled" = 0 OR "totp_secret_encrypted" IS NOT NULL)`
		),
		checkOf('user_totp_last_step_valid', intAtLeast('totp_last_step', 0, { nullable: true })),
		checkOf('user_last_login_at_valid', nullableIsoUtc('last_login_at')),
		uniqueIndex('user_email_live').on(t.email).where(whereLive)
	]
);

/**
 * A login session. Only the SHA-256 hash of the cookie token is stored. Revoking sets deleted_at;
 * expiry is a comparison with absolute_expires_at and last_seen_at at request time. Rows are kept.
 */
export const session = sqliteTable(
	'session',
	{
		...baseColumns(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, restrict),
		/** Hex SHA-256 of the 256-bit cookie token. Unique over all rows, revoked ones included. */
		tokenHash: text('token_hash').notNull(),
		/** 'pending' (password only, minutes) or 'active' (after TOTP). */
		state: text('state').notNull(),
		absoluteExpiresAt: text('absolute_expires_at').notNull(),
		lastSeenAt: text('last_seen_at').notNull(),
		/** Coarse label such as 'Chrome op Android'. The raw user agent is never stored. */
		deviceLabel: text('device_label')
	},
	(t) => [
		timestampsCheck('session'),
		checkOf('session_token_hash_valid', hexDigest('token_hash', 64)),
		checkOf('session_state_valid', inList('state', SESSION_STATES)),
		checkOf('session_times_valid', isoUtc('absolute_expires_at'), isoUtc('last_seen_at')),
		uniqueIndex('session_token_hash_unique').on(t.tokenHash),
		index('session_user_id_idx').on(t.userId)
	]
);

/**
 * One-time recovery codes for a lost authenticator. Only the keyed hash is stored. A used code
 * gets used_at (it stays); regenerating soft-deletes the old set.
 */
export const recoveryCode = sqliteTable(
	'recovery_code',
	{
		...baseColumns(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, restrict),
		/** Hex HMAC-SHA-256 (key derived from APP_SECRET) of the normalised code. */
		codeHash: text('code_hash').notNull(),
		usedAt: text('used_at')
	},
	(t) => [
		timestampsCheck('recovery_code'),
		checkOf('recovery_code_hash_valid', hexDigest('code_hash', 64)),
		checkOf('recovery_code_used_at_valid', nullableIsoUtc('used_at')),
		uniqueIndex('recovery_code_hash_live').on(t.codeHash).where(whereLive),
		index('recovery_code_user_id_idx').on(t.userId)
	]
);

/**
 * A spelling of a person's name that belongs to a person: what the alias review screen records, so
 * the next import resolves the same spelling without asking. One alias belongs to one person
 * (unique among live rows), compared on the normalised form (src/lib/names.ts).
 */
export const personAlias = sqliteTable(
	'person_alias',
	{
		...baseColumns(),
		personId: text('person_id')
			.notNull()
			.references(() => person.id, restrict),
		/** The spelling as written in the source. */
		alias: text('alias').notNull(),
		normalizedAlias: text('normalized_alias').notNull()
	},
	(t) => [
		timestampsCheck('person_alias'),
		uniqueIndex('person_alias_normalized_live').on(t.normalizedAlias).where(whereLive),
		index('person_alias_person_id_idx').on(t.personId)
	]
);

/**
 * One import: an upload of PDFs, or one spreadsheet. It is created when the files are parsed
 * ('previewed') and stays when it is applied, discarded or undone: runs are never removed (triggers,
 * migration 0003). `decisions_json` records what the owner decided at confirmation.
 */
export const importRun = sqliteTable(
	'import_run',
	{
		...baseColumns(),
		source: text('source').notNull(),
		status: text('status').notNull().default('previewed'),
		/** Set when the run is one file (a spreadsheet); NULL for an upload of several PDFs. */
		filename: text('filename'),
		fileSha256: text('file_sha256'),
		startedAt: text('started_at').notNull(),
		finishedAt: text('finished_at'),
		rowsTotal: integer('rows_total').notNull().default(0),
		rowsCreated: integer('rows_created').notNull().default(0),
		rowsUpdated: integer('rows_updated').notNull().default(0),
		rowsSkipped: integer('rows_skipped').notNull().default(0),
		rowsFailed: integer('rows_failed').notNull().default(0),
		/** The user id; plain text like match_revision.changed_by. */
		createdBy: text('created_by'),
		decisionsJson: text('decisions_json'),
		/** One of IMPORT_FORMATS, or NULL for the usual file of the source. Validated in code. */
		format: text('format')
	},
	(t) => [
		timestampsCheck('import_run'),
		checkOf('import_run_source_valid', inList('source', IMPORT_SOURCES)),
		checkOf('import_run_status_valid', inList('status', IMPORT_RUN_STATUSES)),
		checkOf('import_run_started_at_valid', isoUtc('started_at')),
		checkOf('import_run_finished_at_valid', nullableIsoUtc('finished_at')),
		checkOf('import_run_file_sha256_valid', nullableHexDigest('file_sha256', 64)),
		checkOf(
			'import_run_counts_valid',
			intAtLeast('rows_total', 0),
			intAtLeast('rows_created', 0),
			intAtLeast('rows_updated', 0),
			intAtLeast('rows_skipped', 0),
			intAtLeast('rows_failed', 0)
		),
		checkOf('import_run_decisions_json_valid', jsonObject('decisions_json', { nullable: true })),
		index('import_run_status_idx').on(t.status),
		index('import_run_started_at_idx').on(t.startedAt)
	]
);

/**
 * One raw row of an import: one PDF, or one spreadsheet row. `raw_json` is what was read and is
 * kept forever; it never changes (trigger). `result_json` is the journal of what applying the row
 * wrote, which is what an undo walks back.
 */
export const importRow = sqliteTable(
	'import_row',
	{
		...baseColumns(),
		runId: text('run_id')
			.notNull()
			.references(() => importRun.id, restrict),
		/** Sheet name for spreadsheets; NULL for PDFs. */
		sheet: text('sheet'),
		/** 1-based position in the upload or sheet. */
		rowNo: integer('row_no').notNull(),
		/** A stable key of the source row: the SHA-256 of a PDF, the external_id of a sheet row. */
		sourceKey: text('source_key'),
		rawJson: text('raw_json').notNull(),
		status: text('status').notNull().default('pending'),
		matchId: text('match_id').references(() => match.id, restrict),
		/** Short machine code plus text, for a failed row. */
		error: text('error'),
		resultJson: text('result_json')
	},
	(t) => [
		timestampsCheck('import_row'),
		checkOf('import_row_row_no_valid', intAtLeast('row_no', 1)),
		checkOf('import_row_status_valid', inList('status', IMPORT_ROW_STATUSES)),
		checkOf('import_row_raw_json_valid', jsonObject('raw_json')),
		checkOf('import_row_result_json_valid', jsonArrayOrObject('result_json', { nullable: true })),
		index('import_row_run_id_idx').on(t.runId),
		index('import_row_source_key_idx').on(t.sourceKey),
		index('import_row_match_id_idx').on(t.matchId)
	]
);
