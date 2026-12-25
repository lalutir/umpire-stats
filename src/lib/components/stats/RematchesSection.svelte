<script lang="ts">
	import BarChart from '$lib/components/BarChart.svelte';
	import StatTable from '$lib/components/StatTable.svelte';
	import { countCell, rankCell, textCell } from './cells';
	import { nl } from '$lib/i18n/nl';
	import type { rematchStats } from '$lib/server/stats/rematches';
	import { statLink } from '$lib/stats-links';
	import type { Drill, StatsFilter } from '$lib/stats-query';
	import Coverage from './Coverage.svelte';
	import { ANCHOR } from '$lib/urls';

	let { stats, filter }: { stats: ReturnType<typeof rematchStats>; filter: StatsFilter } = $props();

	const text = nl.stats.rematches;
	const list = (drill: Drill) => statLink(filter, drill);
</script>

<section id={ANCHOR.rematches} aria-labelledby="rematches-heading">
	<h2 id="rematches-heading">{text.heading}</h2>
	<Coverage coverage={stats.teamCoverage} {filter} has="teams" />
	{#if stats.teams.length === 0}
		<p>{text.noTeams}</p>
	{:else}
		<BarChart
			bars={stats.teams.map((row) => ({
				key: row.key,
				label: row.name,
				value: row.count,
				text: String(row.count)
			}))}
		/>
		<StatTable
			caption={text.teams}
			header={1}
			columns={[nl.stats.rank, nl.stats.teams.team, nl.stats.matches]}
			rows={stats.teams.map((row) => ({
				key: row.key,
				cells: [rankCell(row), textCell(row.name), countCell(row.count, list({ team: row.key }))]
			}))}
		/>
	{/if}
	<Coverage coverage={stats.pairCoverage} {filter} has="bothteams" />
	{#if stats.pairs.length === 0}
		<p>{text.noPairs}</p>
	{:else}
		<StatTable
			caption={text.pairs}
			header={1}
			columns={[nl.stats.rank, text.pair, nl.stats.matches]}
			rows={stats.pairs.map((row) => ({
				key: JSON.stringify([row.first, row.second]),
				cells: [
					rankCell(row),
					textCell(row.label),
					countCell(row.count, list({ vs1: row.first, vs2: row.second }))
				]
			}))}
		/>
	{/if}
</section>
