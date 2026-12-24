<script lang="ts">
	import BarChart from '$lib/components/BarChart.svelte';
	import StatTable from '$lib/components/StatTable.svelte';
	import { nl } from '$lib/i18n/nl';
	import type { CountRow, competitionStats } from '$lib/server/stats/competitions';
	import { statLink } from '$lib/stats-links';
	import type { Drill, StatsFilter } from '$lib/stats-query';
	import { countCell, groupName, rankCell, textCell } from './cells';
	import Coverage from './Coverage.svelte';
	import { ANCHOR } from '$lib/urls';

	let { stats, filter }: { stats: ReturnType<typeof competitionStats>; filter: StatsFilter } =
		$props();

	const text = nl.stats.competitions;
	const rows = (list: CountRow[], drill: (key: string) => Drill) =>
		list.map((row) => ({
			key: row.key,
			cells: [
				rankCell(row),
				textCell(groupName(row.key, row.label)),
				countCell(row.count, statLink(filter, drill(row.key)))
			]
		}));
</script>

<section id={ANCHOR.competitions} aria-labelledby="competitions-heading">
	<h2 id="competitions-heading">{text.heading}</h2>
	<Coverage coverage={stats.coverage} {filter} has="comp" />
	{#if stats.competitions.length === 0}
		<p>{nl.stats.noData}</p>
	{:else}
		<BarChart
			bars={stats.competitions.map((row) => ({
				key: row.key,
				label: groupName(row.key, row.label),
				value: row.count,
				text: String(row.count)
			}))}
		/>
		<StatTable
			caption={text.competitions}
			header={1}
			columns={[nl.stats.rank, text.competition, nl.stats.matches]}
			rows={rows(stats.competitions, (key) => ({ comp: key }))}
		/>
		<StatTable
			caption={text.groups}
			header={1}
			columns={[nl.stats.rank, text.group, nl.stats.matches]}
			rows={rows(stats.groups, (key) => ({ dclass: key }))}
		/>
		<StatTable
			caption={text.levels}
			header={1}
			columns={[nl.stats.rank, text.level, nl.stats.matches]}
			rows={rows(stats.levels, (key) => ({ level: key }))}
		/>
	{/if}
</section>
