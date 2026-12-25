<script lang="ts">
	import BarChart from '$lib/components/BarChart.svelte';
	import StatTable from '$lib/components/StatTable.svelte';
	import { nl } from '$lib/i18n/nl';
	import type { colleagueStats } from '$lib/server/stats/colleagues';
	import { colleagueLinks } from '$lib/stats-links';
	import { statsSearch, type StatsFilter } from '$lib/stats-query';
	import { countCell, dateCell, meanCell, rankCell, textCell } from './cells';
	import Coverage from './Coverage.svelte';
	import { ANCHOR } from '$lib/urls';

	let { stats, filter }: { stats: ReturnType<typeof colleagueStats>; filter: StatsFilter } =
		$props();

	const text = nl.stats.colleagues;
	const rows = $derived(
		stats.rows.map((row) => {
			const links = colleagueLinks(filter, row.key);
			return {
				key: row.key,
				cells: [
					rankCell(row),
					{
						...textCell(row.name),
						colleague: { id: row.key, query: statsSearch(filter) }
					},
					countCell(row.count, links.count),
					meanCell(row.average, links.average),
					meanCell(row.given, links.given),
					dateCell(row.lastDate, row.lastId)
				]
			};
		})
	);
</script>

<section id={ANCHOR.colleagues} aria-labelledby="colleagues-heading">
	<h2 id="colleagues-heading">{text.heading}</h2>
	<Coverage coverage={stats.coverage} {filter} has="partner" />
	{#if rows.length === 0}
		<p>{nl.stats.noData}</p>
	{:else}
		<BarChart
			bars={stats.rows.map((row) => ({
				key: row.key,
				label: row.name,
				value: row.count,
				text: String(row.count)
			}))}
		/>
		<StatTable
			caption={text.heading}
			header={1}
			columns={[
				nl.stats.rank,
				text.colleague,
				nl.stats.matches,
				nl.stats.average,
				text.given,
				text.last
			]}
			{rows}
		/>
	{/if}
</section>
