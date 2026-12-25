<script lang="ts">
	import { resolve } from '$app/paths';
	import BarChart from '$lib/components/BarChart.svelte';
	import StatTable from '$lib/components/StatTable.svelte';
	import { GRADE_SOURCES } from '$lib/enums';
	import { formatAverage, formatGrade } from '$lib/format';
	import { nl } from '$lib/i18n/nl';
	import type { GradeGroup, gradeStats } from '$lib/server/stats/grades';
	import { gradeLinks, tournamentLink } from '$lib/stats-links';
	import type { Drill, StatsFilter } from '$lib/stats-query';
	import { countCell, groupName, meanCell, meanText, textCell } from './cells';
	import Coverage from './Coverage.svelte';
	import { ANCHOR, toPublic } from '$lib/urls';

	let { stats, filter }: { stats: ReturnType<typeof gradeStats>; filter: StatsFilter } = $props();

	const text = nl.stats.grades;
	// 'other' only when there is such a grade.
	const sources = $derived(
		GRADE_SOURCES.filter((source) => source !== 'other' || stats.sources.other.n > 0)
	);
	const links = $derived(gradeLinks(filter));

	const groupRows = (
		groups: GradeGroup[],
		drill: (key: string) => Drill,
		label: (group: GradeGroup) => string
	) =>
		groups.map((group) => {
			const to = gradeLinks(filter, drill(group.key));
			return {
				key: group.key,
				cells: [
					textCell(label(group)),
					meanCell(group.overall, to.overall),
					...sources.map((source) => meanCell(group.sources[source], to.source(source)))
				]
			};
		});
	const columns = $derived([
		text.group,
		text.overallColumn,
		...sources.map((source) => nl.history.sources[source])
	]);
	const discipline = (key: string) =>
		key === 'outdoor' || key === 'indoor' ? nl.matches.disciplines[key] : nl.stats.unknown;
</script>

<section id={ANCHOR.grades} aria-labelledby="grades-heading">
	<h2 id="grades-heading">{text.heading}</h2>
	<Coverage coverage={stats.coverage} {filter} has="grade" />
	{#if stats.overall.n === 0}
		<p>{nl.stats.noData}</p>
	{:else}
		<p>
			{text.overall}
			<a href={resolve(toPublic(`/matches?${links.overall}`) as '/')}>{meanText(stats.overall)}</a>
		</p>
		<BarChart
			max={10}
			bars={sources
				.filter((source) => stats.sources[source].value !== null)
				.map((source) => ({
					key: source,
					label: nl.history.sources[source],
					value: stats.sources[source].value!,
					text: formatAverage(stats.sources[source].value!)
				}))}
		/>
		<StatTable
			caption={text.bySource}
			columns={[text.source, nl.stats.average]}
			rows={sources.map((source) => ({
				key: source,
				cells: [
					textCell(nl.history.sources[source]),
					meanCell(stats.sources[source], links.source(source))
				]
			}))}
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
		<StatTable
			caption={text.byDiscipline}
			{columns}
			rows={groupRows(
				stats.byDiscipline,
				(key) => ({ ddiscipline: key as Drill['ddiscipline'] }),
				(group) => discipline(group.key)
			)}
		/>
	{/if}
	{#if stats.tournaments.length > 0}
		<StatTable
			caption={text.tournaments}
			header={1}
			columns={[nl.stats.season, text.tournament, text.grade, nl.stats.matches]}
			rows={stats.tournaments.map((row) => {
				const query = tournamentLink(filter, row.seasonId, row.competitionKey);
				return {
					key: `${row.seasonId} ${row.competitionKey}`,
					cells: [
						textCell(row.season),
						textCell(row.competition),
						{ text: formatGrade(row.score10), sort: row.score10, query },
						countCell(row.matches, query)
					]
				};
			})}
		/>
	{/if}
</section>
