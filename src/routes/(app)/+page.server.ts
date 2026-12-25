import { redirect } from '@sveltejs/kit';
import { getAuthContext } from '$lib/server/auth/context';
import { openDevelopmentPoints } from '$lib/server/db/feedback-entries';
import { isOwner } from '$lib/server/import/http';
import { toPublic } from '$lib/urls';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (!isOwner(locals)) redirect(303, toPublic('/login'));
	return {
		points: openDevelopmentPoints(getAuthContext().db).map((point) => ({
			id: point.id,
			text: point.text,
			status: point.pointStatus as 'open' | 'in_progress'
		}))
	};
};
