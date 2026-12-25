<script lang="ts">
	import BarChart from '$lib/components/BarChart.svelte';
	import ReportTable from '$lib/components/ReportTable.svelte';
	import { formatAverage } from '$lib/format';
	import { nl } from '$lib/i18n/nl';
	import type { Report } from '$lib/server/stats/report';
	import { basedOn } from './text';

	let { cards }: { cards: NonNullable<Report['cards']> } = $props();

	const text = nl.stats.cards;
	const colours = ['green', 'yellow', 'red'] as const;
</script>

<section aria-labelledby="report-cards">
	<h2 id="report-cards">{nl.report.sections.cards}</h2>
	<p>{basedOn(nl.report.fields.cards, cards.coverage)}</p>
	{#if cards.overall.known === 0}
		<p>{nl.stats.noData}</p>
	{:else}
		<BarChart
			bars={colours.map((colour) => ({
				key: colour,
				label: text[colour],
				value: cards.overall[colour],
				text: String(cards.overall[colour])
			}))}
		/>
		<ReportTable
			caption={text.totals}
			columns={[text.colour, nl.stats.count]}
			rows={[...colours, 'total' as const].map((colour) => [
				text[colour],
				String(cards.overall[colour])
			])}
		/>
		<ReportTable
			caption={text.perMatch}
			columns={[text.measure, text.value]}
			rows={[
				[text.known, String(cards.overall.known)],
				[text.average, formatAverage(cards.overall.average!)],
				[text.max, String(cards.overall.max)],
				[text.none, String(cards.overall.none)]
			]}
		/>
	{/if}
</section>
