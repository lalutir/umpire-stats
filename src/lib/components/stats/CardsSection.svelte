<script lang="ts">
	import BarChart from '$lib/components/BarChart.svelte';
	import StatTable from '$lib/components/StatTable.svelte';
	import { formatAverage } from '$lib/format';
	import { nl } from '$lib/i18n/nl';
	import type { CardGroup, cardStats } from '$lib/server/stats/cards';
	import { cardLinks } from '$lib/stats-links';
	import type { Drill, StatsFilter } from '$lib/stats-query';
	import { countCell, groupName, textCell, type Cell } from './cells';
	import Coverage from './Coverage.svelte';
	import { ANCHOR } from '$lib/urls';

	let { stats, filter }: { stats: ReturnType<typeof cardStats>; filter: StatsFilter } = $props();

	const text = nl.stats.cards;
	const colours = ['green', 'yellow', 'red'] as const;
	const links = $derived(cardLinks(filter, {}, stats.overall));

	const averageCell = (value: number | null, query: string): Cell => ({
		text: value === null ? nl.stats.none : formatAverage(value),
		sort: value,
		query: value === null ? undefined : query
	});
	const maxCell = (value: number | null, query: string): Cell =>
		value === null ? { text: nl.stats.none, sort: null } : countCell(value, query);

	const columns = [
		text.group,
		text.known,
		text.green,
		text.yellow,
		text.red,
		text.total,
		text.average,
		text.max,
		text.none
	];
	const groupRows = (
		groups: CardGroup[],
		drill: (key: string) => Drill,
		label: (group: CardGroup) => string
	) =>
		groups.map((group) => {
			const { summary } = group;
			const to = cardLinks(filter, drill(group.key), summary);
			return {
				key: group.key,
				cells: [
					textCell(label(group)),
					countCell(summary.known, to.known),
					countCell(summary.green, to.green),
					countCell(summary.yellow, to.yellow),
					countCell(summary.red, to.red),
					countCell(summary.total, to.total),
					averageCell(summary.average, to.average),
					maxCell(summary.max, to.max),
					countCell(summary.none, to.none)
				]
			};
		});
</script>

<section id={ANCHOR.cards} aria-labelledby="cards-heading">
	<h2 id="cards-heading">{text.heading}</h2>
	<Coverage coverage={stats.coverage} {filter} has="cards" />
	{#if stats.overall.known === 0}
		<p>{nl.stats.noData}</p>
	{:else}
		<BarChart
			bars={colours.map((colour) => ({
				key: colour,
				label: text[colour],
				value: stats.overall[colour],
				text: String(stats.overall[colour])
			}))}
		/>
		<StatTable
			caption={text.totals}
			columns={[text.colour, nl.stats.count]}
			rows={([...colours, 'total'] as const).map((colour) => ({
				key: colour,
				cells: [textCell(text[colour]), countCell(stats.overall[colour], links[colour])]
			}))}
		/>
		<StatTable
			caption={text.perMatch}
			columns={[text.measure, text.value]}
			rows={[
				{
					key: 'known',
					cells: [textCell(text.known), countCell(stats.overall.known, links.known)]
				},
				{
					key: 'average',
					cells: [textCell(text.average), averageCell(stats.overall.average, links.average)]
				},
				{ key: 'max', cells: [textCell(text.max), maxCell(stats.overall.max, links.max)] },
				{ key: 'none', cells: [textCell(text.none), countCell(stats.overall.none, links.none)] }
			]}
		/>
		<StatTable
			caption={text.bySeason}
			{columns}
			rows={groupRows(
				stats.bySeason,
				(key) => ({ dseason: key }),
				(group) => group.label
			)}
		/>
		<StatTable
			caption={text.byClass}
			{columns}
			rows={groupRows(
				stats.byClass,
				(key) => ({ dclass: key }),
				(group) => groupName(group.key, group.label)
			)}
		/>
	{/if}
</section>
