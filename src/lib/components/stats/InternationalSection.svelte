<script lang="ts">
	import { resolve } from '$app/paths';
	import BarChart from '$lib/components/BarChart.svelte';
	import StatTable from '$lib/components/StatTable.svelte';
	import { formatGrade } from '$lib/format';
	import { countCell, groupName, rankCell, textCell } from './cells';
	import { nl } from '$lib/i18n/nl';
	import type { internationalStats } from '$lib/server/stats/international';
	import { statLink } from '$lib/stats-links';
	import type { Drill, StatsFilter } from '$lib/stats-query';
	import Coverage from './Coverage.svelte';
	import { ANCHOR, toPublic } from '$lib/urls';

	let { stats, filter }: { stats: ReturnType<typeof internationalStats>; filter: StatsFilter } =
		$props();

	const text = nl.stats.international;
	const list = (drill: Drill) => statLink(filter, drill);
	const abroad = (drill: Drill = {}) => list({ dscope: 'international', ...drill });
	const graded = $derived(stats.tournaments.filter((row) => row.score10 !== null));
	const groups = $derived([
		{
			key: 'countries',
			caption: text.countries,
			column: text.country,
			rows: stats.countries,
			drill: (key: string): Drill => ({ team: key })
		},
		{
			key: 'competitions',
			caption: text.competitions,
			column: nl.stats.competitions.competition,
			rows: stats.competitions,
			drill: (key: string): Drill => ({ comp: key })
		},
		{
			key: 'categories',
			caption: text.categories,
			column: text.category,
			rows: stats.categories,
			drill: (key: string): Drill => ({ cat: key })
		}
	]);
</script>

<section id={ANCHOR.international} aria-labelledby="international-heading">
	<h2 id="international-heading">{text.heading}</h2>
	{#if stats.total === 0}
		<p>{text.none}</p>
	{:else}
		<p>{text.total} <a href={resolve(toPublic(`/matches?${abroad()}`) as '/')}>{stats.total}</a></p>
		{#if graded.length > 0}
			<h3>{text.gradesChart}</h3>
			<BarChart
				max={10}
				bars={graded.map((row) => ({
					key: `${row.seasonId} ${row.competitionKey}`,
					label: `${row.season} ${row.competition}`,
					value: row.score10!,
					text: formatGrade(row.score10!)
				}))}
			/>
		{/if}
		{#if stats.tournaments.length > 0}
			<StatTable
				caption={text.tournaments}
				header={1}
				columns={[nl.stats.season, text.tournament, nl.stats.matches, text.grade]}
				rows={stats.tournaments.map((row) => {
					const query = list({ tseason: row.seasonId, tcomp: row.competitionKey });
					return {
						key: `${row.seasonId} ${row.competitionKey}`,
						cells: [
							textCell(row.season),
							textCell(row.competition),
							countCell(row.count, query),
							row.score10 === null
								? { text: nl.stats.none, sort: null }
								: { text: formatGrade(row.score10), sort: row.score10, query }
						]
					};
				})}
			/>
		{/if}
		<Coverage coverage={stats.coverage} {filter} has="teams" base={{ dscope: 'international' }} />
		{#each groups as group (group.key)}
			{#if group.rows.length > 0}
				<h3>{group.caption}</h3>
				<BarChart
					bars={group.rows.map((row) => ({
						key: row.key,
						label: groupName(row.label),
						value: row.count,
						text: String(row.count)
					}))}
				/>
				<StatTable
					caption={group.caption}
					header={1}
					columns={[nl.stats.rank, group.column, nl.stats.matches]}
					rows={group.rows.map((row) => ({
						key: row.key,
						cells: [
							rankCell(row),
							textCell(groupName(row.label)),
							countCell(row.count, abroad(group.drill(row.key)))
						]
					}))}
				/>
			{/if}
		{/each}
	{/if}
</section>
