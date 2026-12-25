// The load and the action of the teams and venues pages, which differ only in what they merge.

import { redirect, type RequestEvent } from '@sveltejs/kit';
import { mergeForm, parseFields } from '../competition-form';
import { getAuthContext } from './auth/context';
import { listMergeItems, mergeRecords, previewMerge, type MergeKind } from './db/merge';
import { ManageError } from './db/seasons';
import { isOwner } from './import/http';
import { submit } from './manage';
import { internalQuery, toPublic } from '../urls';

export function loadMergePage(
	kind: MergeKind,
	{ locals, url }: Pick<RequestEvent, 'locals' | 'url'>
) {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	const { db } = getAuthContext();
	const query = internalQuery(url.searchParams);
	const chosen = {
		source: query.get('source') ?? '',
		target: query.get('target') ?? ''
	};

	let preview = null;
	let problem: { field: string; code: string } | null = null;
	if (query.has('source')) {
		const parsed = parseFields(mergeForm.omit({ count: true }), chosen);
		if (!parsed.ok) {
			const [field, code] = Object.entries(parsed.errors)[0];
			problem = { field, code };
		} else {
			try {
				preview = previewMerge(db, kind, parsed.data.source, parsed.data.target);
			} catch (cause) {
				if (!(cause instanceof ManageError)) throw cause;
				problem = { field: cause.field, code: cause.code };
			}
		}
	}

	const done = query.get('done') ?? '';
	return {
		items: listMergeItems(db, kind),
		chosen,
		preview,
		problem,
		done: /^\d{1,6}$/.test(done) ? Number(done) : null
	};
}

export function mergeAction(
	kind: MergeKind,
	event: Pick<RequestEvent, 'locals' | 'request' | 'getClientAddress'>
) {
	return submit(event, 'merge', mergeForm, (context, data) => {
		const count = mergeRecords(context, kind, data.source, data.target, data.count);
		return `/${kind}s?done=${count}`;
	});
}
