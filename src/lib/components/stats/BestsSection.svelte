<script lang="ts">
	import StatTable from '$lib/components/StatTable.svelte';
	import { formatGrade } from '$lib/format';
	import { countCell, dateCell, itemName, matchCell, meanCell, textCell } from './cells';
	import { nl } from '$lib/i18n/nl';
	import type { bestsStats } from '$lib/server/stats/bests';
	import { statLink } from '$lib/stats-links';
	import type { Drill, StatsFilter } from '$lib/stats-query';
	import Coverage from './Coverage.svelte';
	import { ANCHOR } from '$lib/urls';

	let { stats, filter }: { stats: ReturnType<typeof bestsStats>; filter: StatsFilter } = $props();

	const text = nl.stats.bests;
	const list = (drill: Drill) => statLink(filter, drill);

	const records = $derived(
		(
			[
				['highest', text.highest, stats.highest],
				['lowest', text.lowest, stats.lowest]
			] as const
		).flatMap(([key, label, record]) => {
			if (!record) return [];
			const query = list({ overall: record.key });
			return [
				{
					key,
					cells: [
						textCell(label),
						{ text: formatGrade(record.value), sort: record.value, query },
						countCell(record.count, query)
					]
				}
			];
		})
	);
	const items = $derived(
		(
			[
				[text.bestItem, stats.bestItems],
				[text.weakestItem, stats.weakestItems]
			] as const
		).flatMap(([label, entries]) =>
			entries.map((entry) => ({
				key: `${label} ${entry.item}`,
				cells: [
					textCell(label),
					textCell(itemName(entry.item)),
					meanCell(entry.average, list({ item: entry.item }))
				]
			}))
		)
	);
</script>

<section id={ANCHOR.bests} aria-labelledby="bests-heading">
	<h2 id="bests-heading">{text.heading}</h2>
	<Coverage coverage={stats.coverage} {filter} has="date" />
	{#if records.length === 0}
		<p>{nl.stats.noData}</p>
	{:else}
		<StatTable
			caption={text.grades}
			columns={[text.record, text.value, text.matches]}
			rows={records}
		/>
	{/if}
	{#if items.length > 0}
		<StatTable
			caption={text.items}
			columns={[text.record, nl.stats.items.item, nl.stats.average]}
			rows={items}
		/>
	{/if}
	{#if stats.runs.length > 0}
		<p class="hint">{text.runIntro}</p>
		<StatTable
			caption={text.runs}
			columns={[text.from, text.to, text.matches]}
			rows={stats.runs.map((run) => ({
				key: run.from,
				cells: [
					dateCell(run.fromDate),
					dateCell(run.toDate),
					countCell(run.length, list({ rfrom: run.from, rto: run.to }))
				]
			}))}
		/>
	{/if}
	{#if stats.milestones.length === 0}
		<p>{text.noMilestone}</p>
	{:else}
		<StatTable
			caption={text.milestones}
			columns={[text.milestone, nl.stats.date]}
			rows={stats.milestones.map((entry) => ({
				key: entry.matchId,
				cells: [
					{
						...matchCell(text.nth.replace('{number}', String(entry.number)), entry.matchId),
						sort: entry.number
					},
					dateCell(entry.date)
				]
			}))}
		/>
	{/if}
</section>
