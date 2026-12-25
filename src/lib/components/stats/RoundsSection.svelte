<script lang="ts">
	import BarChart from '$lib/components/BarChart.svelte';
	import StatTable from '$lib/components/StatTable.svelte';
	import { countCell, groupName, textCell } from './cells';
	import { nl } from '$lib/i18n/nl';
	import type { roundStats } from '$lib/server/stats/rounds';
	import { statLink } from '$lib/stats-links';
	import type { StatsFilter } from '$lib/stats-query';
	import Coverage from './Coverage.svelte';
	import { ANCHOR } from '$lib/urls';

	let { stats, filter }: { stats: ReturnType<typeof roundStats>; filter: StatsFilter } = $props();

	const text = nl.stats.rounds;
	const competition = (row: ReturnType<typeof roundStats>['rounds'][number]) =>
		groupName(row.competitionKey, row.competition ?? undefined);
</script>

<section id={ANCHOR.rounds} aria-labelledby="rounds-heading">
	<h2 id="rounds-heading">{text.heading}</h2>
	<Coverage coverage={stats.coverage} {filter} has="round" />
	{#if stats.rounds.length === 0}
		<p>{text.empty}</p>
	{:else}
		<BarChart
			bars={stats.rounds.map((row) => ({
				key: row.key,
				label: `${row.season} · ${competition(row)} · ${row.round}`,
				value: row.count,
				text: String(row.count)
			}))}
		/>
		<StatTable
			caption={text.caption}
			header={1}
			columns={[text.season, text.competition, text.round, nl.stats.matches]}
			rows={stats.rounds.map((row) => ({
				key: row.key,
				cells: [
					textCell(row.season),
					textCell(competition(row)),
					textCell(row.round),
					countCell(
						row.count,
						statLink(filter, {
							dseason: row.seasonId,
							comp: row.competitionKey,
							round: row.roundKey
						})
					)
				]
			}))}
		/>
	{/if}
</section>
