import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { DISCIPLINES } from '$lib/enums';
import { fill } from '$lib/i18n/format';
import { nl } from '$lib/i18n/nl';
import { getAuthContext } from '$lib/server/auth/context';
import { readForm } from '$lib/server/auth/schemas';
import {
	BulkEditError,
	type BulkEditCode,
	bulkSetClassification,
	filterFrom,
	listBulkMatches,
	listSeasonOptions,
	MAX_BULK_IDS,
	MAX_COMPETITION_NAME
} from '$lib/server/db/bulk-edit';
import { isOwner, runContext } from '$lib/server/import/http';
import { ACTION, ANCHOR, internalQuery, toPublic } from '$lib/urls';
import type { Actions, PageServerLoad } from './$types';

/** The query parameters that make up the list the owner is looking at. */
const LIST_PARAMS = ['season', 'scope', 'source', 'empty', 'page'] as const;

function listQuery(url: URL): string {
	const search = new URLSearchParams();
	const asked = internalQuery(url.searchParams);
	for (const key of LIST_PARAMS) {
		const value = asked.get(key);
		if (value) search.set(key, value);
	}
	return search.toString();
}

export const load: PageServerLoad = ({ locals, url }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db } = getAuthContext();
	const asked = internalQuery(url.searchParams);
	const filter = filterFrom({
		seasonId: asked.get('season'),
		scope: asked.get('scope'),
		source: asked.get('source'),
		disciplineEmpty: asked.get('empty')
	});
	const list = listBulkMatches(db, filter, Number(asked.get('page') ?? '1'));

	// The result of the last edit rides along in the URL: <changed>.<selected>.
	const done = /^(\d{1,3})\.(\d{1,3})$/.exec(asked.get('done') ?? '');

	// The list the form posts back to, so the filter and the page survive a refused request.
	const query = new URLSearchParams(listQuery(url));
	query.delete('page');
	if (list.page > 1) query.set('page', String(list.page));
	return {
		seasons: listSeasonOptions(db),
		filter: {
			season: filter.seasonId ?? '',
			scope: filter.scope ?? '',
			source: filter.source ?? '',
			empty: filter.disciplineEmpty === true
		},
		list,
		maxIds: MAX_BULK_IDS,
		query: query.toString(),
		done: done ? { changed: Number(done[1]), selected: Number(done[2]) } : null
	};
};

/** The discipline select: a discipline, or empty for 'leave it as it is'. */
const FORM_DISCIPLINES = ['', ...DISCIPLINES] as const;

const bulkForm = z.object({
	ids: z.array(z.string().max(64)).max(MAX_BULK_IDS + 1),
	discipline: z.enum(FORM_DISCIPLINES),
	competition: z.string().max(MAX_COMPETITION_NAME * 4)
});

/** The element a refusal is about, so the message at the top of the page can link to it. */
const FIELD_OF_ERROR: Record<string, string> = {
	no_change: 'discipline',
	bad_discipline: 'discipline',
	bad_competition: 'competition'
};
// Everything else is about the selection; the list heading is where it starts.
const SELECTION = ANCHOR.list;

function messageOf(code: BulkEditCode): string {
	const texts: Record<string, string> = nl.bulk.errors;
	return fill(texts[code], { max: code === 'too_many' ? MAX_BULK_IDS : MAX_COMPETITION_NAME });
}

/** The refusal for a form that does not fit the schema, named after the field that broke it. */
function codeOfSchemaIssue(path: ReadonlyArray<PropertyKey>): BulkEditCode {
	if (path[0] === 'ids') return path.length === 1 ? 'too_many' : 'bad_id';
	return path[0] === 'competition' ? 'bad_competition' : 'bad_discipline';
}

export const actions: Actions = {
	[ACTION.apply]: async (event) => {
		if (!isOwner(event.locals)) return fail(403, { message: nl.bulk.errors.unauthorised });
		const form = await readForm(event.request);
		const text = (name: string) => {
			const value = form.get(name);
			return typeof value === 'string' ? value : '';
		};
		const ids = form.getAll('ids').filter((value): value is string => typeof value === 'string');
		const parsed = bulkForm.safeParse({
			ids,
			discipline: text('discipline'),
			competition: text('competition')
		});
		// What the owner filled in comes back with a refusal, so a forgotten field does not cost them a
		// long selection and a typed name. Only values the form itself can produce are echoed.
		const kept = {
			ids: ids.slice(0, MAX_BULK_IDS).map((id) => id.slice(0, 64)),
			discipline: (FORM_DISCIPLINES as readonly string[]).includes(text('discipline'))
				? text('discipline')
				: '',
			competition: text('competition').slice(0, MAX_COMPETITION_NAME * 4)
		};
		// A form the schema refuses gets the message of the field that broke it, not a generic one.
		if (!parsed.success) {
			const code = codeOfSchemaIssue(parsed.error.issues[0]?.path ?? []);
			return fail(400, {
				message: messageOf(code),
				field: FIELD_OF_ERROR[code] ?? SELECTION,
				...kept
			});
		}

		const context = runContext(event, event.locals.user.id);
		let result;
		try {
			result = bulkSetClassification(
				context.db,
				{ now: context.now, userId: context.userId, ipHash: context.ipHash },
				{
					ids: parsed.data.ids,
					discipline: parsed.data.discipline === '' ? undefined : parsed.data.discipline,
					competition: parsed.data.competition.trim() === '' ? undefined : parsed.data.competition
				}
			);
		} catch (cause) {
			if (cause instanceof BulkEditError) {
				return fail(400, {
					message: messageOf(cause.code),
					field: FIELD_OF_ERROR[cause.code] ?? SELECTION,
					...kept
				});
			}
			throw cause;
		}

		const search = new URLSearchParams(listQuery(event.url));
		search.set('done', `${result.changed}.${result.selected}`);
		redirect(303, toPublic(`/matches/bulk?${search.toString()}`));
	}
};
