<script lang="ts">
	import BarChart from '$lib/components/BarChart.svelte';
	import ReportTable from '$lib/components/ReportTable.svelte';
	import { itemName } from '$lib/components/stats/cells';
	import { formatAverage } from '$lib/format';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import type { Report } from '$lib/server/stats/report';
	import { basedOn, comparison } from './text';

	let {
		grades,
		previousSeason,
		minMatches
	}: { grades: NonNullable<Report['grades']>; previousSeason: string; minMatches: number } =
		$props();

	const text = nl.report;
	const columns = $derived([
		nl.feedback.now,
		fill(nl.feedback.currentSeason, { season: previousSeason }),
		nl.feedback.change
	]);
	const empty = $derived(grades.overall.current.n === 0 && grades.overall.previous.n === 0);
	const bars = $derived(
		grades.sources.flatMap(({ source, current }) =>
			current.value === null
				? []
				: [
						{
							key: source,
							label: nl.history.sources[source],
							value: current.value,
							text: formatAverage(current.value)
						}
					]
		)
	);
</script>

<section aria-labelledby="report-grades">
	<h2 id="report-grades">{text.sections.grades}</h2>
	<p>{basedOn(text.fields.grades, grades.coverage.grades)}</p>
	{#if empty}
		<p>{nl.stats.noData}</p>
	{:else}
		<p>{fill(text.changeHint, { count: minMatches })}</p>
		{#if bars.length > 0}
			<p>{text.chart}</p>
			<BarChart max={10} {bars} />
		{/if}
		<ReportTable
			caption={text.gradesCaption}
			columns={[nl.stats.grades.source, ...columns]}
			rows={[
				[text.allSources, ...comparison(grades.overall)],
				...grades.sources.map((row) => [nl.history.sources[row.source], ...comparison(row)])
			]}
		/>
		{#if grades.items.length > 0}
			<ReportTable
				caption={text.itemsCaption}
				columns={[nl.stats.items.item, nl.stats.grades.source, ...columns]}
				rows={grades.items.map((row) => [
					itemName(row.item),
					nl.history.sources[row.source],
					...comparison(row)
				])}
			/>
		{/if}
		<p>{basedOn(text.fields.items, grades.coverage.items)}</p>
	{/if}
</section>
