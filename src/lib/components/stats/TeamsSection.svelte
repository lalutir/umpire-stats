<script lang="ts">
	import { resolve } from '$app/paths';
	import BarChart from '$lib/components/BarChart.svelte';
	import StatTable from '$lib/components/StatTable.svelte';
	import { nl } from '$lib/i18n/nl';
	import type { teamStats } from '$lib/server/stats/teams';
	import { teamLinks } from '$lib/stats-links';
	import { statsSearch, type StatsFilter } from '$lib/stats-query';
	import { countCell, dateCell, meanCell, rankCell, textCell } from './cells';
	import Coverage from './Coverage.svelte';
	import { ANCHOR, toPublic } from '$lib/urls';

	let {
		stats,
		filter,
		club
	}: { stats: ReturnType<typeof teamStats>; filter: StatsFilter; club: boolean } = $props();

	const text = nl.stats.teams;
	const heading = $derived(club ? text.clubHeading : text.heading);
	const rows = $derived(
		stats.rows.map((row) => {
			const links = teamLinks(filter, row.key, club);
			return {
				key: row.key,
				cells: [
					rankCell(row),
					textCell(row.name),
					countCell(row.count, links.count),
					countCell(row.home, links.home),
					countCell(row.away, links.away),
					dateCell(row.lastDate, row.lastId),
					meanCell(row.average, links.average)
				]
			};
		})
	);
</script>

<section id={ANCHOR.teams} aria-labelledby="teams-heading">
	<h2 id="teams-heading">{heading}</h2>
	<p>
		<a
			class="button secondary"
			href={resolve(toPublic(`/stats?${statsSearch(filter, { club: !club })}`) as '/')}
			data-sveltekit-reload="false"
			data-sveltekit-noscroll
			data-sveltekit-keepfocus
		>
			{club ? text.groupByTeam : text.groupByClub}
		</a>
	</p>
	<Coverage coverage={stats.coverage} {filter} has="teams" />
	{#if rows.length === 0}
		<p>{nl.stats.noData}</p>
	{:else}
		<BarChart
			bars={stats.rows.map((row) => ({
				key: row.key,
				label: row.name,
				value: row.count,
				text: String(row.count)
			}))}
		/>
		{#key club}
			<StatTable
				caption={heading}
				header={1}
				columns={[
					nl.stats.rank,
					club ? text.club : text.team,
					nl.stats.matches,
					text.home,
					text.away,
					text.last,
					nl.stats.average
				]}
				{rows}
			/>
		{/key}
	{/if}
</section>
