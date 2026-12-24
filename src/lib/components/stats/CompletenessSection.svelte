<script lang="ts">
	import { resolve } from '$app/paths';
	import BarChart from '$lib/components/BarChart.svelte';
	import StatTable from '$lib/components/StatTable.svelte';
	import { FEEDBACK_SOURCES } from '$lib/feedback-items';
	import { countCell, dateCell, matchCell, percentCell, textCell } from './cells';
	import { nl } from '$lib/i18n/nl';
	import type { completenessStats } from '$lib/server/stats/completeness';
	import { statLink } from '$lib/stats-links';
	import type { Drill, StatsFilter } from '$lib/stats-query';
	import { ANCHOR, toPublic } from '$lib/urls';

	let { stats, filter }: { stats: ReturnType<typeof completenessStats>; filter: StatsFilter } =
		$props();

	const text = nl.stats.completeness;
	const list = (drill: Drill) => statLink(filter, drill);
	const national = (drill: Drill = {}) => list({ dscope: 'national', ...drill });
</script>

<section id={ANCHOR.completeness} aria-labelledby="completeness-heading">
	<h2 id="completeness-heading">{text.heading}</h2>
	<p class="hint">{text.intro}</p>
	{#if stats.due === 0}
		<p>{nl.stats.noNational}</p>
	{:else}
		<p>{text.due} <a href={resolve(toPublic(`/matches?${national()}`) as '/')}>{stats.due}</a></p>
		<BarChart
			max={100}
			bars={stats.sources.map((row) => ({
				key: row.source,
				label: nl.history.sources[row.source],
				value: (row.present / stats.due) * 100,
				text: percentCell(row.present, stats.due).text
			}))}
		/>
		<StatTable
			caption={text.rates}
			columns={[nl.stats.grades.source, text.received, text.missing, text.rate]}
			rows={stats.sources.map((row) => ({
				key: row.source,
				cells: [
					textCell(nl.history.sources[row.source]),
					countCell(row.present, national({ source: row.source })),
					countCell(row.missing, national({ missing: row.source })),
					percentCell(row.present, stats.due)
				]
			}))}
		/>
	{/if}
	<StatTable
		caption={text.todo}
		columns={[text.todoItem, nl.stats.matches]}
		rows={(['cards', 'teams', 'colleague'] as const).map((missing) => ({
			key: missing,
			cells: [textCell(text[missing]), countCell(stats.todo[missing], list({ missing }))]
		}))}
	/>
	{#if stats.matches.length > 0}
		<StatTable
			caption={text.forms}
			header={1}
			columns={[
				nl.stats.date,
				nl.stats.match,
				...FEEDBACK_SOURCES.map((source) => nl.history.sources[source]),
				text.count
			]}
			rows={stats.matches.map((row) => ({
				key: row.matchId,
				cells: [
					dateCell(row.date),
					matchCell(row.match, row.matchId),
					...FEEDBACK_SOURCES.map((source) => textCell(row.present[source] ? text.yes : text.no)),
					{ text: String(row.count), sort: row.count }
				]
			}))}
		/>
	{/if}
</section>
