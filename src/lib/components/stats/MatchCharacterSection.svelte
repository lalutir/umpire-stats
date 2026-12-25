<script lang="ts">
	import { resolve } from '$app/paths';
	import BarChart from '$lib/components/BarChart.svelte';
	import StatTable from '$lib/components/StatTable.svelte';
	import {
		countCell,
		dateCell,
		matchCell,
		meanCell,
		meanText,
		percentCell,
		textCell
	} from './cells';
	import { nl } from '$lib/i18n/nl';
	import type { matchCharacterStats } from '$lib/server/stats/match-character';
	import { statLink } from '$lib/stats-links';
	import type { Drill, StatsFilter } from '$lib/stats-query';
	import Coverage from './Coverage.svelte';
	import { ANCHOR, toPublic } from '$lib/urls';

	let { stats, filter }: { stats: ReturnType<typeof matchCharacterStats>; filter: StatsFilter } =
		$props();

	const text = nl.stats.character;
	const list = (drill: Drill) => statLink(filter, drill);
</script>

<section id={ANCHOR.character} aria-labelledby="character-heading">
	<h2 id="character-heading">{text.heading}</h2>
	<Coverage coverage={stats.coverage} {filter} has="score" />
	{#if stats.goals.n === 0}
		<p>{nl.stats.noData}</p>
	{:else}
		<p>
			{text.goals}
			<a href={resolve(toPublic(`/matches?${list({ has: 'score' })}`) as '/')}>
				{meanText(stats.goals)}
			</a>
		</p>
		<h3>{text.outcomeCaption}</h3>
		<BarChart
			bars={stats.outcomes.map((row) => ({
				key: row.outcome,
				label: text.outcomes[row.outcome],
				value: row.count,
				text: String(row.count)
			}))}
		/>
		<StatTable
			caption={text.outcomeCaption}
			columns={[text.outcome, nl.stats.matches, nl.stats.share]}
			rows={stats.outcomes.map((row) => ({
				key: row.outcome,
				cells: [
					textCell(text.outcomes[row.outcome]),
					countCell(row.count, list({ outcome: row.outcome })),
					percentCell(row.count, stats.goals.n)
				]
			}))}
		/>
		<h3>{text.differences}</h3>
		<BarChart
			bars={stats.differences.map((row) => ({
				key: String(row.diff),
				label: String(row.diff),
				value: row.count,
				text: String(row.count)
			}))}
		/>
		<StatTable
			caption={text.differences}
			columns={[text.difference, nl.stats.matches, nl.stats.share]}
			rows={stats.differences.map((row) => ({
				key: String(row.diff),
				cells: [
					{ text: String(row.diff), sort: row.diff },
					countCell(row.count, list({ diff: row.diff })),
					percentCell(row.count, stats.goals.n)
				]
			}))}
		/>
		<StatTable
			caption={text.highest}
			header={1}
			columns={[nl.stats.date, nl.stats.match, text.score, text.total]}
			rows={stats.highest.map((row) => ({
				key: row.matchId,
				cells: [
					dateCell(row.date),
					matchCell(row.match, row.matchId),
					textCell(row.score),
					{ text: String(row.goals), sort: row.goals }
				]
			}))}
		/>
	{/if}
	{#if stats.cards.length > 0}
		<Coverage coverage={stats.cardCoverage} {filter} has="cardscore" />
		<StatTable
			caption={text.cards}
			columns={[text.difference, text.cardsAverage]}
			rows={stats.cards.map((row) => ({
				key: String(row.diff),
				cells: [
					{ text: String(row.diff), sort: row.diff },
					meanCell(row.average, list({ diff: row.diff, has: 'cards' }))
				]
			}))}
		/>
	{/if}
</section>
