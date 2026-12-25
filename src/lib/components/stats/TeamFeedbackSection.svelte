<script lang="ts">
	import BarChart from '$lib/components/BarChart.svelte';
	import StatTable from '$lib/components/StatTable.svelte';
	import { formatAverage } from '$lib/format';
	import { meanCell, textCell } from './cells';
	import { nl } from '$lib/i18n/nl';
	import type { teamFeedbackStats } from '$lib/server/stats/team-feedback';
	import { statLink } from '$lib/stats-links';
	import type { Drill, StatsFilter } from '$lib/stats-query';
	import Coverage from './Coverage.svelte';
	import { ANCHOR } from '$lib/urls';

	let { stats, filter }: { stats: ReturnType<typeof teamFeedbackStats>; filter: StatsFilter } =
		$props();

	const text = nl.stats.teamFeedback;
	const list = (drill: Drill) => statLink(filter, drill);
</script>

<section id={ANCHOR.teamFeedback} aria-labelledby="team-feedback-heading">
	<h2 id="team-feedback-heading">{text.heading}</h2>
	<Coverage coverage={stats.coverage} {filter} has="teamresult" />
	{#if stats.rows.every((row) => row.average.n === 0)}
		<p>{nl.stats.noData}</p>
	{:else}
		<BarChart
			max={10}
			bars={stats.rows.flatMap((row) =>
				row.average.value === null
					? []
					: [
							{
								key: row.result,
								label: text.results[row.result],
								value: row.average.value,
								text: formatAverage(row.average.value)
							}
						]
			)}
		/>
		<StatTable
			caption={text.heading}
			columns={[text.result, nl.stats.average]}
			rows={stats.rows.map((row) => ({
				key: row.result,
				cells: [
					textCell(text.results[row.result]),
					meanCell(row.average, list({ result: row.result }))
				]
			}))}
		/>
	{/if}
</section>
