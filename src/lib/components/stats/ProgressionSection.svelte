<script lang="ts">
	import BarChart from '$lib/components/BarChart.svelte';
	import StatTable from '$lib/components/StatTable.svelte';
	import { countCell, dateCell, groupName, meanCell, textCell } from './cells';
	import { nl } from '$lib/i18n/nl';
	import type { progressionStats } from '$lib/server/stats/progression';
	import { statLink } from '$lib/stats-links';
	import type { Drill, StatsFilter } from '$lib/stats-query';
	import Coverage from './Coverage.svelte';
	import { ANCHOR } from '$lib/urls';

	let { stats, filter }: { stats: ReturnType<typeof progressionStats>; filter: StatsFilter } =
		$props();

	const text = nl.stats.progression;
	const list = (drill: Drill) => statLink(filter, drill);
</script>

<section id={ANCHOR.progression} aria-labelledby="progression-heading">
	<h2 id="progression-heading">{text.heading}</h2>
	<Coverage coverage={stats.coverage} {filter} has="comp" />
	{#if stats.rows.length === 0}
		<p>{nl.stats.noData}</p>
	{:else}
		<BarChart
			bars={stats.rows.map((row) => ({
				key: `${row.group} ${row.level}`,
				label: `${groupName(row.group)} - ${groupName(row.label)}`,
				value: row.count,
				text: String(row.count)
			}))}
		/>
		<StatTable
			caption={text.levels}
			header={1}
			columns={[text.group, text.level, text.first, nl.stats.matches, nl.stats.average]}
			rows={stats.rows.map((row) => {
				const drill = { dclass: row.group, level: row.level };
				return {
					key: `${row.group} ${row.level}`,
					cells: [
						textCell(groupName(row.group)),
						textCell(groupName(row.label)),
						dateCell(row.firstDate, row.firstId),
						countCell(row.count, list(drill)),
						meanCell(row.average, list({ ...drill, has: 'grade' }))
					]
				};
			})}
		/>
		<StatTable
			caption={text.seasons}
			header={2}
			columns={[nl.stats.season, text.group, text.level, nl.stats.matches]}
			rows={stats.seasons.map((row) => ({
				key: `${row.seasonId} ${row.group} ${row.level}`,
				cells: [
					textCell(row.season),
					textCell(groupName(row.group)),
					textCell(groupName(row.label)),
					countCell(row.count, list({ dseason: row.seasonId, dclass: row.group, level: row.level }))
				]
			}))}
		/>
	{/if}
</section>
