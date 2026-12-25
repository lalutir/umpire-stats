<script lang="ts">
	import { resolve } from '$app/paths';
	import { nl } from '$lib/i18n/nl';
	import type { Coverage } from '$lib/server/stats/types';
	import { statLink } from '$lib/stats-links';
	import type { Drill, Has, StatsFilter } from '$lib/stats-query';
	import { toPublic } from '$lib/urls';

	// Shown only when a statistic could use fewer matches than the filters select, so a half
	// filled database never looks complete.
	let {
		coverage,
		filter,
		has,
		base = {}
	}: {
		coverage: Coverage;
		filter: StatsFilter;
		has: Has;
		/** Narrows both numbers, for a statistic about only some of the matches. */
		base?: Drill;
	} = $props();
</script>

{#if coverage.covered < coverage.total}
	<p class="notice">
		{nl.stats.coverageBefore}
		<a href={resolve(toPublic(`/matches?${statLink(filter, { ...base, has })}`) as '/')}>
			{coverage.covered}
		</a>
		{nl.stats.coverageBetween}
		<a href={resolve(toPublic(`/matches?${statLink(filter, base)}`) as '/')}>{coverage.total}</a>
		{nl.stats.coverageAfter}
	</p>
{/if}

<style>
	a {
		display: inline-block;
		min-width: 1.5rem;
		padding: 0.25rem;
		color: var(--color-primary);
		font-weight: 600;
		text-align: center;
	}
</style>
