<script lang="ts">
	import BarChart from '$lib/components/BarChart.svelte';
	import StatTable from '$lib/components/StatTable.svelte';
	import { countCell, rankCell, textCell } from './cells';
	import { nl } from '$lib/i18n/nl';
	import type { venueStats } from '$lib/server/stats/venues';
	import { statLink } from '$lib/stats-links';
	import type { Drill, StatsFilter } from '$lib/stats-query';
	import Coverage from './Coverage.svelte';
	import { ANCHOR } from '$lib/urls';

	let { stats, filter }: { stats: ReturnType<typeof venueStats>; filter: StatsFilter } = $props();

	const text = nl.stats.venues;
	const list = (drill: Drill) => statLink(filter, drill);
</script>

<section id={ANCHOR.venues} aria-labelledby="venues-heading">
	<h2 id="venues-heading">{text.heading}</h2>
	<Coverage coverage={stats.coverage} {filter} has="venue" />
	{#if stats.venues.length === 0}
		<p>{nl.stats.noData}</p>
	{:else}
		<BarChart
			bars={stats.venues.map((row) => ({
				key: row.venue,
				label: row.label,
				value: row.count,
				text: String(row.count)
			}))}
		/>
		<StatTable
			caption={text.venues}
			header={1}
			columns={[nl.stats.rank, text.venue, nl.stats.matches]}
			rows={stats.venues.map((row) => ({
				key: row.venue,
				cells: [
					rankCell(row),
					textCell(row.label),
					countCell(row.count, list({ venue: row.venue }))
				]
			}))}
		/>
		{#if stats.halls.length > 0}
			<StatTable
				caption={text.halls}
				header={1}
				columns={[nl.stats.rank, text.hall, nl.stats.matches]}
				rows={stats.halls.map((row) => ({
					key: JSON.stringify([row.venue, row.hall]),
					cells: [
						rankCell(row),
						textCell(row.label),
						countCell(row.count, list({ venue: row.venue, hall: row.hall }))
					]
				}))}
			/>
		{/if}
	{/if}
</section>
