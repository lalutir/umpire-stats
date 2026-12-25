<script lang="ts">
	import { resolve } from '$app/paths';
	import { nl } from '$lib/i18n/nl';
	import { statsSearch, type StatsFilter } from '$lib/stats-query';
	import { toPublic } from '$lib/urls';

	// The pages of the statistics section. Each link keeps the filters.
	let { filter, current }: { filter: StatsFilter; current: string } = $props();

	const VIEWS = [
		'overview',
		'development',
		'feedback',
		'matches',
		'people',
		'international',
		'completeness'
	] as const;
	const query = $derived(statsSearch(filter));
</script>

<nav aria-label={nl.stats.views.label}>
	<ul>
		{#each VIEWS as view (view)}
			<li>
				<a
					href={resolve(
						toPublic(view === 'overview' ? `/stats?${query}` : `/stats/${view}?${query}`) as '/'
					)}
					aria-current={view === current ? 'page' : undefined}
				>
					{nl.stats.views[view]}
				</a>
			</li>
		{/each}
	</ul>
</nav>

<style>
	ul {
		display: flex;
		flex-wrap: wrap;
		column-gap: var(--space);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	a {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
		text-underline-offset: 0.25em;
	}

	a[aria-current='page'] {
		text-decoration-thickness: 0.25rem;
	}
</style>
