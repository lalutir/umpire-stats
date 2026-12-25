<script lang="ts">
	import BarChart from '$lib/components/BarChart.svelte';
	import StatTable from '$lib/components/StatTable.svelte';
	import { countCell, gapCell, groupName, meanCell, rankCell, textCell } from './cells';
	import { nl } from '$lib/i18n/nl';
	import type { coachStats } from '$lib/server/stats/coaches';
	import { statLink } from '$lib/stats-links';
	import type { Drill, StatsFilter } from '$lib/stats-query';
	import Coverage from './Coverage.svelte';
	import { ANCHOR } from '$lib/urls';

	let { stats, filter }: { stats: ReturnType<typeof coachStats>; filter: StatsFilter } = $props();

	const text = nl.stats.coaches;
	const list = (drill: Drill) => statLink(filter, drill);
</script>

<section id={ANCHOR.coaches} aria-labelledby="coaches-heading">
	<h2 id="coaches-heading">{text.heading}</h2>
	<Coverage coverage={stats.coverage} {filter} has="coach" />
	{#if stats.rows.length === 0}
		<p>{nl.stats.noData}</p>
	{:else}
		<BarChart
			bars={stats.rows.map((row) => ({
				key: row.key,
				label: groupName(row.name),
				value: row.count,
				text: String(row.count)
			}))}
		/>
		<StatTable
			caption={text.heading}
			header={1}
			columns={[nl.stats.rank, text.coach, nl.stats.matches, text.average, text.gap]}
			rows={stats.rows.map((row) => ({
				key: row.key,
				cells: [
					rankCell(row),
					textCell(groupName(row.name)),
					countCell(row.count, list({ coach: row.key })),
					meanCell(row.average, list({ coach: row.key })),
					gapCell(row.gap, list({ coach: row.key, pair: 'coach' }))
				]
			}))}
		/>
	{/if}
</section>
