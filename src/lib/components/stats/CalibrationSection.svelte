<script lang="ts">
	import StatTable from '$lib/components/StatTable.svelte';
	import { gapCell, itemName, textCell } from './cells';
	import { nl } from '$lib/i18n/nl';
	import type { calibrationStats } from '$lib/server/stats/calibration';
	import { statLink } from '$lib/stats-links';
	import type { Drill, StatsFilter } from '$lib/stats-query';
	import Coverage from './Coverage.svelte';
	import { ANCHOR } from '$lib/urls';

	let { stats, filter }: { stats: ReturnType<typeof calibrationStats>; filter: StatsFilter } =
		$props();

	const text = nl.stats.calibration;
	const list = (drill: Drill) => statLink(filter, drill);
</script>

<section id={ANCHOR.calibration} aria-labelledby="calibration-heading">
	<h2 id="calibration-heading">{text.heading}</h2>
	<p class="hint">{text.intro}</p>
	<Coverage coverage={stats.coverage} {filter} has="calibration" />
	{#if stats.rows.length === 0}
		<p>{nl.stats.noData}</p>
	{:else}
		<StatTable
			caption={text.caption}
			columns={[text.other, text.gap]}
			rows={stats.rows.map((row) => ({
				key: row.source,
				cells: [
					textCell(nl.history.sources[row.source]),
					gapCell(row.gap, list({ pair: row.source }))
				]
			}))}
		/>
		{#each stats.rows as row (row.source)}
			{#if row.items.length > 0}
				<StatTable
					caption={text.items.replace('{source}', nl.history.sources[row.source])}
					columns={[nl.stats.items.item, text.gap]}
					rows={row.items.map((entry) => ({
						key: entry.item,
						cells: [
							textCell(itemName(entry.item)),
							gapCell(entry.gap, list({ pair: row.source, item: entry.item }))
						]
					}))}
				/>
			{/if}
		{/each}
	{/if}
</section>
