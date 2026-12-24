<script lang="ts">
	import StatTable from '$lib/components/StatTable.svelte';
	import TrendChart from '$lib/components/TrendChart.svelte';
	import { formatAverage, formatDate, formatGrade } from '$lib/format';
	import { matchCell, meanCell, textCell } from './cells';
	import { nl } from '$lib/i18n/nl';
	import type { trendStats } from '$lib/server/stats/trend';
	import { statLink } from '$lib/stats-links';
	import type { Drill, StatsFilter } from '$lib/stats-query';
	import Coverage from './Coverage.svelte';
	import { ANCHOR } from '$lib/urls';

	let { stats, filter }: { stats: ReturnType<typeof trendStats>; filter: StatsFilter } = $props();

	const text = nl.stats.trend;
	const list = (drill: Drill) => statLink(filter, drill);

	const marker = (series: ReturnType<typeof trendStats>['series'][number]) =>
		series.points.findIndex((point) => point.matchId === series.change?.matchId);
</script>

<section id={ANCHOR.trend} aria-labelledby="trend-heading">
	<h2 id="trend-heading">{text.heading}</h2>
	<p class="hint">{text.intro}</p>
	<Coverage coverage={stats.coverage} {filter} has="trend" />
	{#if stats.series.length === 0}
		<p>{nl.stats.noData}</p>
	{:else}
		{#each stats.series as series (series.source)}
			<h3>{nl.history.sources[series.source]}</h3>
			{#if series.change}
				<p class="notice">{text.change.replace('{date}', formatDate(series.change.date))}</p>
			{/if}
			<TrendChart
				points={series.points.map((point) => ({
					key: point.matchId,
					value: point.score10,
					rolling: point.rolling
				}))}
				marker={marker(series)}
				markerLabel={text.marker}
			/>
			<StatTable
				caption={text.points.replace('{source}', nl.history.sources[series.source])}
				columns={[nl.stats.date, text.grade, text.rolling]}
				rows={[...series.points].reverse().map((point) => ({
					key: point.matchId,
					cells: [
						{ ...matchCell(formatDate(point.date), point.matchId), sort: point.date },
						{ text: formatGrade(point.score10), sort: point.score10 },
						{ text: formatAverage(point.rolling), sort: point.rolling }
					]
				}))}
			/>
			<StatTable
				caption={text.seasons.replace('{source}', nl.history.sources[series.source])}
				columns={[nl.stats.season, nl.stats.average]}
				rows={series.seasons.map((season) => ({
					key: season.key,
					cells: [
						textCell(season.label),
						// The average counts dated matches only, so the list must leave the others out.
						meanCell(
							season.average,
							list({ dseason: season.key, source: series.source, has: 'date' })
						)
					]
				}))}
			/>
		{/each}
	{/if}
</section>
