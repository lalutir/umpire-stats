<script lang="ts">
	import { resolve } from '$app/paths';
	import Heatmap from '$lib/components/Heatmap.svelte';
	import StatTable from '$lib/components/StatTable.svelte';
	import { nl } from '$lib/i18n/nl';
	import type { ScoreRow, Scorelines } from '$lib/server/stats/scorelines';
	import { scoreLinks, statLink } from '$lib/stats-links';
	import type { StatsFilter } from '$lib/stats-query';
	import { countCell, rankCell, textCell } from './cells';
	import Coverage from './Coverage.svelte';
	import { ANCHOR, toPublic } from '$lib/urls';

	let { stats, filter }: { stats: Scorelines; filter: StatsFilter } = $props();

	const text = nl.stats.scorelines;
	const columns = [nl.stats.rank, text.score, nl.stats.count, text.shootouts];
	const rows = (list: ScoreRow[], kind: 'score' | 'norm') =>
		list.map((row) => {
			const links = scoreLinks(filter, kind, row.score);
			return {
				key: row.score,
				cells: [
					rankCell(row),
					textCell(row.score),
					countCell(row.count, links.count),
					countCell(row.shootouts, links.shootouts)
				]
			};
		});
</script>

<section id={ANCHOR.scorelines} aria-labelledby="scorelines-heading">
	<h2 id="scorelines-heading">{text.heading}</h2>
	<Coverage coverage={stats.coverage} {filter} has="score" />
	{#if stats.played.length === 0}
		<p>{nl.stats.noData}</p>
	{:else}
		{#if stats.shootouts > 0}
			<p>
				{text.shootoutTotal}
				<a href={resolve(toPublic(`/matches?${statLink(filter, { has: 'shootout' })}`) as '/')}>
					{stats.shootouts}
				</a>
			</p>
		{/if}
		<Heatmap
			caption={text.heatmap}
			cells={stats.cells}
			query={(home, away) => scoreLinks(filter, 'score', `${home}-${away}`).count}
		/>
		<StatTable caption={text.played} header={1} {columns} rows={rows(stats.played, 'score')} />
		<StatTable
			caption={text.normalised}
			header={1}
			{columns}
			rows={rows(stats.normalised, 'norm')}
		/>
	{/if}
</section>
