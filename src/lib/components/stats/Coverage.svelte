<script lang="ts">
	import { resolve } from '$app/paths';
	import { nl } from '$lib/i18n/nl';
	import type { Coverage } from '$lib/server/stats/types';
	import { statLink } from '$lib/stats-links';
	import type { Has, StatsFilter } from '$lib/stats-query';

	// Shown only when a statistic could use fewer matches than the filters select, so a half
	// filled database never looks complete.
	let { coverage, filter, has }: { coverage: Coverage; filter: StatsFilter; has: Has } = $props();
</script>

{#if coverage.covered < coverage.total}
	<p class="notice">
		{nl.stats.coverageBefore}
		<a href={resolve(`/matches?${statLink(filter, { has })}`)}>{coverage.covered}</a>
		{nl.stats.coverageBetween}
		<a href={resolve(`/matches?${statLink(filter)}`)}>{coverage.total}</a>
		{nl.stats.coverageAfter}
	</p>
{/if}

<style>
	a {
		display: inline-block;
		min-width: 1.5rem;
		padding: 0.25rem;
		text-align: center;
	}
</style>
