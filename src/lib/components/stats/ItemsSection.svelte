<script lang="ts">
	import RadarChart from '$lib/components/RadarChart.svelte';
	import StatTable from '$lib/components/StatTable.svelte';
	import { FEEDBACK_SOURCES } from '$lib/feedback-items';
	import { itemName, meanCell, textCell } from './cells';
	import { nl } from '$lib/i18n/nl';
	import type { itemStats } from '$lib/server/stats/items';
	import { statLink } from '$lib/stats-links';
	import type { Drill, StatsFilter } from '$lib/stats-query';
	import Coverage from './Coverage.svelte';
	import { ANCHOR } from '$lib/urls';

	let { stats, filter }: { stats: ReturnType<typeof itemStats>; filter: StatsFilter } = $props();

	const text = nl.stats.items;
	const list = (drill: Drill) => statLink(filter, drill);
	const sources = $derived(
		FEEDBACK_SOURCES.filter((source) => stats.rows.some((row) => row.sources[source].n > 0))
	);
	// The partner form's one overall item is no strength or weakness to compare with the others.
	const axes = $derived(stats.rows.filter((row) => row.item !== 'algeheel_beeld'));
</script>

<section id={ANCHOR.items} aria-labelledby="items-heading">
	<h2 id="items-heading">{text.heading}</h2>
	<p class="hint">{text.intro}</p>
	<Coverage coverage={stats.coverage} {filter} has="items" />
	{#if stats.rows.length === 0}
		<p>{nl.stats.noData}</p>
	{:else}
		{#if axes.length >= 3}
			<p class="hint">{text.chart}</p>
			<RadarChart
				axes={axes.map((row) => itemName(row.item))}
				series={sources.map((source) => ({
					key: source,
					label: nl.history.sources[source],
					values: axes.map((row) => row.sources[source].value)
				}))}
			/>
		{/if}
		<StatTable
			caption={text.caption}
			columns={[text.item, ...sources.map((source) => nl.history.sources[source])]}
			rows={stats.rows.map((row) => ({
				key: row.item,
				cells: [
					textCell(itemName(row.item)),
					...sources.map((source) =>
						meanCell(row.sources[source], list({ item: row.item, source }))
					)
				]
			}))}
		/>
	{/if}
</section>
