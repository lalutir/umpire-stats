// The tournament report importer on a database with the tournament's matches from the sheet.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setNote, updateMatch } from '../../src/lib/server/db/matches';
import { loadStatsFacts } from '../../src/lib/server/db/stats-facts';
import { createTournament } from '../../src/lib/server/db/tournaments';
import { assignmentKey } from '../../src/lib/server/import/report/execute';
import {
	applyReportRun,
	createReportRun,
	discardReportRun,
	listReportRuns,
	previewReportRun,
	storedReportSummary,
	undoReportRun
} from '../../src/lib/server/import/report/lifecycle';
import {
	listRuns,
	loadRun,
	RunNotFoundError,
	RunStateError,
	UndoBlockedError
} from '../../src/lib/server/import/runs';
import {
	InvalidDecisionError,
	NO_DECISIONS,
	type Decisions
} from '../../src/lib/server/import/types';
import { createReportEnv } from '../helpers/report-env';
import { buildReportPdf, NOTE_TEXT, REPORT_ROWS, type ReportSpec } from '../helpers/report-pdf';

let env: ReturnType<typeof createReportEnv>;
beforeEach(() => {
	env = createReportEnv();
});
afterEach(() => env.close());

const upload = (spec: ReportSpec = {}) =>
	createReportRun(env.ctx, { name: 'report.pdf', bytes: new Uint8Array(buildReportPdf(spec)) });
const preview = (runId: string, decisions: Decisions = NO_DECISIONS) =>
	previewReportRun(env.t.db, runId, decisions).outcome;
const refOf = (runId: string, matchText: string) =>
	preview(runId).rows.find((row) => row.assignment.matchText === matchText)!.ref;
const notes = () =>
	env.rows<{ match_id: string; body: string; author_name: string; source: string }>(
		'SELECT match_id, body, author_name, source FROM match_note WHERE deleted_at IS NULL'
	);
const importAll = async (spec: ReportSpec = {}, decisions: Decisions = NO_DECISIONS) => {
	const run = await upload(spec);
	if (!run.closed) applyReportRun(env.ctx, run.runId, decisions);
	return run;
};

describe('preview', () => {
	it('links the U1 and U2 matches, skips the others and writes nothing', async () => {
		const { runId, closed } = await upload();
		expect(closed).toBe(false);
		const outcome = preview(runId);

		expect(outcome.rows.map((row) => [row.assignment.matchText, row.matchId])).toEqual([
			['GER v FRA (W50)', env.ids.gerFra],
			['BELB v ITAB (MIMC50 B)', null],
			['NZLP v CAN IMC (WIMC50)', env.ids.nzlCan50],
			['NZLP v CAN IMC (WIMC45)', env.ids.nzlCan45],
			['IRL v SCO (50M Pool D)', env.ids.irlSco],
			['SCO v IRL (45M Pool E)', env.ids.irlSco45]
		]);
		expect(outcome.totals).toEqual({ dated: 5, updated: 6, notes: 6, reserve: 1, unlinked: 0 });
		expect(env.count('match', 'WHERE match_date IS NOT NULL')).toBe(0);
		expect(env.count('match_note')).toBe(0);
		expect(env.count('attachment')).toBe(0);
	});
});

describe('confirm', () => {
	it('gives the matches their date, time and score, in the order the match has', async () => {
		await importAll();
		expect(env.match(env.ids.gerFra)).toMatchObject({
			match_date: '2019-07-19',
			kickoff_at: '2019-07-19T08:20:00.000Z',
			home_score: 4,
			away_score: 1
		});
		// reported as SCO v IRL 4 - 2, stored as Ireland v Scotland; the season does not move
		expect(env.match(env.ids.irlSco45)).toMatchObject({
			match_date: '2019-08-03',
			home_score: 2,
			away_score: 4,
			season_id: env.seasonId
		});
		// the shoot-out is not part of the score, and statistics know there was one
		expect(env.match(env.ids.irlSco)).toMatchObject({ home_score: 2, away_score: 2 });
		const facts = loadStatsFacts(env.t.db);
		expect(facts.matches.find((fact) => fact.id === env.ids.irlSco)?.shootout).toBe(true);
		expect(env.match(env.ids.extra)).toMatchObject({ match_date: null });
	});

	it('puts the feedback on every match of the tournament, and keeps the grade', async () => {
		await importAll();
		expect(notes()).toHaveLength(6);
		for (const note of notes()) {
			expect(note).toMatchObject({ source: 'coach', body: NOTE_TEXT, author_name: 'DEVRIES Sam' });
		}
		expect(notes().map((note) => note.match_id)).toContain(env.ids.extra);
		// the report's mark is stored nowhere
		expect(env.rows('SELECT score_10 FROM tournament_grade')).toEqual([{ score_10: 8.2 }]);
		expect(env.count('match_grade')).toBe(0);
	});

	it('keeps the report as an original and writes a revision per changed match', async () => {
		const { runId } = await importAll();
		const [file] = env.rows<{ stored_path: string; source: string }>(
			'SELECT stored_path, source FROM attachment'
		);
		expect(file.source).toBe('other');
		expect(existsSync(join(env.ctx.attachmentsDir, file.stored_path))).toBe(true);
		expect(
			env.count('match_revision', `WHERE match_id = '${env.ids.gerFra}' AND reason = 'import'`)
		).toBe(2);
		expect(env.count('audit_log', "WHERE action = 'import.applied'")).toBe(1);
		const [run] = listReportRuns(env.t.db);
		expect(run).toMatchObject({ id: runId, status: 'applied', rowsTotal: 6, rowsUpdated: 5 });
		expect(storedReportSummary(run)?.totals.dated).toBe(5);
	});

	it('writes no start time for a tournament outside the Netherlands', async () => {
		await importAll({ location: 'Testville, GER' });
		expect(env.match(env.ids.gerFra)).toMatchObject({
			match_date: '2019-07-19',
			kickoff_at: null
		});
	});

	it('adds the day of the tournament the match is on', async () => {
		const tournamentId = createTournament(env.ctx, {
			name: 'Masters',
			season: env.seasonId,
			discipline: null,
			scope: 'international',
			venue: null,
			competition: null
		});
		updateMatch(env.t.db, env.ids.gerFra, { tournamentId });
		const { runId } = await importAll();
		expect(env.rows('SELECT day_date FROM tournament_day WHERE deleted_at IS NULL')).toEqual([
			{ day_date: '2019-07-19' }
		]);
		expect(env.match(env.ids.gerFra).tournament_day_id).not.toBeNull();

		undoReportRun(env.ctx, runId);
		expect(env.count('tournament_day', 'WHERE deleted_at IS NULL')).toBe(0);
		expect(env.match(env.ids.gerFra)).toMatchObject({
			tournament_id: tournamentId,
			tournament_day_id: null,
			match_date: null
		});
	});

	it('cannot be applied twice', async () => {
		const { runId } = await importAll();
		expect(() => applyReportRun(env.ctx, runId, NO_DECISIONS)).toThrow(RunStateError);
	});
});

describe('running it again', () => {
	it('changes nothing and closes at once', async () => {
		await importAll();
		const revisions = env.count('match_revision');
		const again = await upload();
		expect(again.closed).toBe(true);
		expect(env.count('match_revision')).toBe(revisions);
		expect(env.count('match_note')).toBe(6);
		expect(env.count('attachment')).toBe(1);
		expect(env.count('import_row', "WHERE status = 'updated'")).toBe(6);
	});

	it('keeps a note changed by hand unless the owner says replace', async () => {
		await importAll();
		setNote(env.t.db, env.ids.gerFra, {
			source: 'coach',
			body: 'My own words',
			editedAt: '2026-12-27T10:00:00.000Z'
		});
		const { runId, closed } = await upload();
		expect(closed).toBe(false);
		const kept = preview(runId).notes.filter((note) => note.status === 'kept');
		expect(kept.map((note) => [note.match.matchId, note.existing])).toEqual([
			[env.ids.gerFra, 'My own words']
		]);

		applyReportRun(env.ctx, runId, { ...NO_DECISIONS, notes: { [kept[0].ref]: 'replace' } });
		expect(notes().find((note) => note.match_id === env.ids.gerFra)?.body).toBe(NOTE_TEXT);
		undoReportRun(env.ctx, runId);
		expect(notes().find((note) => note.match_id === env.ids.gerFra)?.body).toBe('My own words');
	});
});

describe("the owner's choices", () => {
	it('can leave an assignment out, or move it to another match', async () => {
		const other = env.add('Germany', 'France', 'Womens O55');
		const { runId } = await upload();
		const esp = refOf(runId, 'GER v FRA (W50)');
		const aus = refOf(runId, 'NZLP v CAN IMC (WIMC50)');
		applyReportRun(env.ctx, runId, {
			...NO_DECISIONS,
			links: { [esp]: other },
			skip: { [aus]: true }
		});
		expect(env.match(other).match_date).toBe('2019-07-19');
		expect(env.match(env.ids.gerFra).match_date).toBeNull();
		expect(env.match(env.ids.nzlCan50).match_date).toBeNull();

		// a later upload remembers the chosen match
		const again = await upload();
		const row = preview(again.runId).rows.find((one) => one.ref === esp);
		expect(row?.matchId).toBe(other);
	});

	it('gives one match to one assignment only', async () => {
		const { runId } = await upload();
		const first = refOf(runId, 'NZLP v CAN IMC (WIMC50)');
		const second = refOf(runId, 'NZLP v CAN IMC (WIMC45)');
		const outcome = preview(runId, {
			...NO_DECISIONS,
			links: { [first]: env.ids.nzlCan45, [second]: env.ids.nzlCan45 }
		});
		expect(outcome.rows.find((row) => row.ref === second)).toMatchObject({
			matchId: null,
			reason: 'match_taken'
		});
	});

	it('refuses a match that is not offered', async () => {
		const { runId } = await upload();
		const ref = refOf(runId, 'GER v FRA (W50)');
		expect(() => preview(runId, { ...NO_DECISIONS, links: { [ref]: env.ids.extra } })).toThrow(
			InvalidDecisionError
		);
	});

	it('never overwrites another date', async () => {
		updateMatch(env.t.db, env.ids.gerFra, { matchDate: '2019-07-20' });
		const { runId } = await upload();
		const ref = refOf(runId, 'GER v FRA (W50)');
		const chosen = { ...NO_DECISIONS, links: { [ref]: env.ids.gerFra } };
		expect(preview(runId).rows.find((row) => row.ref === ref)?.matchId).toBeNull();
		expect(preview(runId, chosen).rows.find((row) => row.ref === ref)).toMatchObject({
			reason: 'date_differs',
			fills: { date: null, time: null, score: null }
		});
		applyReportRun(env.ctx, runId, chosen);
		expect(env.match(env.ids.gerFra)).toMatchObject({
			match_date: '2019-07-20',
			home_score: null
		});
	});

	it('writes nothing when the report is not imported', async () => {
		const { runId } = await upload();
		discardReportRun(env.ctx, runId);
		expect(env.count('match', 'WHERE match_date IS NOT NULL')).toBe(0);
		expect(env.count('import_row', "WHERE status = 'pending'")).toBe(0);
	});
});

describe('undo', () => {
	it('puts the matches back and hides the notes and the original', async () => {
		const { runId } = await importAll();
		undoReportRun(env.ctx, runId);
		expect(env.count('match', 'WHERE match_date IS NOT NULL OR home_score IS NOT NULL')).toBe(0);
		expect(notes()).toEqual([]);
		expect(env.count('attachment', 'WHERE deleted_at IS NULL')).toBe(0);
		expect(env.count('match', 'WHERE deleted_at IS NULL')).toBe(6);
		expect(listReportRuns(env.t.db)[0].status).toBe('undone');
	});

	it('refuses when a match was changed since', async () => {
		const { runId } = await importAll();
		updateMatch(env.t.db, env.ids.gerFra, { notes: 'later' });
		expect(() => undoReportRun(env.ctx, runId)).toThrow(UndoBlockedError);
		expect(env.count('match', 'WHERE match_date IS NOT NULL')).toBe(5);
	});
});

describe('apart from the feedback form imports', () => {
	it('is neither listed nor opened as one', async () => {
		const { runId } = await upload();
		expect(listRuns(env.t.db)).toEqual([]);
		expect(() => loadRun(env.t.db, runId)).toThrow(RunNotFoundError);
		expect(listReportRuns(env.t.db).map((run) => run.id)).toEqual([runId]);
	});

	it('names an assignment the same on every download', () => {
		const one = {
			competition: REPORT_ROWS[0].competition,
			matchText: REPORT_ROWS[0].match,
			home: 'GER',
			away: 'FRA',
			date: '2019-07-19',
			time: '10:20',
			result: null,
			role: 'U1'
		};
		expect(assignmentKey('Cup', one)).toBe(assignmentKey('Cup', { ...one, result: '4 - 1' }));
		expect(assignmentKey('Cup', one)).not.toBe(assignmentKey('Cup', { ...one, time: '13:00' }));
	});
});
