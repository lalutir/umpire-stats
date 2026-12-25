// The proposals for matches imported before tournaments existed. All names are fictional.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { updateMatch } from '../../src/lib/server/db/matches';
import { listTournaments } from '../../src/lib/server/db/tournaments';
import type { ManageContext } from '../../src/lib/server/db/seasons';
import { findOrCreateSeason } from '../../src/lib/server/import/entities';
import { NO_DECISIONS, type Decisions } from '../../src/lib/server/import/types';
import {
	applyBackfill,
	previewBackfill,
	StaleBackfillError
} from '../../src/lib/server/tournaments/backfill';
import { internationalFeedback } from '../../src/lib/server/tournaments/summary';
import { createMatch } from '../../src/lib/server/db/matches';
import { createRefassistEnv } from '../helpers/refassist-env';
import { matchCardHtml, tournamentCardHtml } from '../helpers/refassist-page';
import { rawInsert } from '../helpers/test-db';

let env: ReturnType<typeof createRefassistEnv>;
let context: ManageContext;
beforeEach(() => {
	env = createRefassistEnv();
	context = { db: env.t.db, now: env.ctx.now, userId: null };
});
afterEach(() => env.t.close());

const NOW = '2026-09-14T10:00:00.000Z';
const preview = () => previewBackfill(env.t.db, NOW);
const confirm = (items: ReturnType<typeof preview>): Decisions => ({
	...NO_DECISIONS,
	events: Object.fromEntries(items.map((item) => [item.ref, item.value]))
});
const revisions = (items: ReturnType<typeof preview>) =>
	Object.fromEntries(items.map((item) => [item.ref, item.revision]));

describe('backfill', () => {
	it('proposes from the stored rows, writes the confirmed ones once, refuses stale rows', () => {
		env.importPage([
			tournamentCardHtml({ title: 'NK Proef', range: 'za 20 jun - zo 21 jun 2026' }),
			matchCardHtml({ id: '1', date: 'za 20 jun 2026', venue: 'Proefpark' })
		]);
		const items = preview();
		expect(items).toMatchObject([{ name: 'NK Proef', value: 'new', revision: 1 }]);
		expect(env.count('tournament')).toBe(0);
		expect(applyBackfill(context, NO_DECISIONS, revisions(items))).toBe(0);

		const [{ id }] = env.rows<{ id: string }>('SELECT id FROM match');
		updateMatch(env.t.db, id, { notes: 'Intussen' });
		expect(() => applyBackfill(context, confirm(items), revisions(items))).toThrow(
			StaleBackfillError
		);
		expect(env.count('tournament')).toBe(0);

		const fresh = preview();
		expect(applyBackfill(context, confirm(fresh), revisions(fresh))).toBe(1);
		expect(env.count('match_revision')).toBe(3);
		expect(env.count('audit_log', "WHERE action = 'tournament.backfill'")).toBe(1);
		expect(preview()).toEqual([]);
		// posting the same form again changes nothing
		expect(applyBackfill(context, confirm(fresh), revisions(fresh))).toBe(0);
		expect(env.count('match_revision')).toBe(3);
	});

	it('links international matches and shows their grade once, without copying it', () => {
		const seasonId = findOrCreateSeason(env.t.db, '2025-2026', NOW);
		const competitionId = rawInsert(env.t.sqlite, 'competition', {
			name: 'Proef Cup',
			season_id: seasonId,
			scope: 'international'
		});
		rawInsert(env.t.sqlite, 'tournament_grade', {
			competition_id: competitionId,
			season_id: seasonId,
			score_10: 8
		});
		for (const round of ['Poule', 'Finale']) {
			createMatch(env.t.db, { seasonId, competitionId, scope: 'international', round });
		}
		const grades = () => env.rows('SELECT * FROM tournament_grade');
		const rounds = () => env.rows('SELECT round FROM match ORDER BY round');
		const before = [grades(), rounds()];

		const items = preview();
		expect(items).toHaveLength(2);
		expect(applyBackfill(context, confirm(items), revisions(items))).toBe(2);
		const [row] = listTournaments(env.t.db);
		expect(row).toMatchObject({ name: 'Proef Cup', competitionId, days: [] });
		expect(internationalFeedback(env.t.db, row.competitionId, seasonId)).toEqual({
			grade: 8,
			note: null
		});
		expect([grades(), rounds()]).toEqual(before);
	});
});
