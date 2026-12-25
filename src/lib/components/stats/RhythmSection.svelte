<script lang="ts">
	import { resolve } from '$app/paths';
	import BarChart from '$lib/components/BarChart.svelte';
	import StatTable from '$lib/components/StatTable.svelte';
	import { formatAverage, formatDate } from '$lib/format';
	import { countCell, dateCell, textCell } from './cells';
	import { nl } from '$lib/i18n/nl';
	import type { rhythmStats } from '$lib/server/stats/rhythm';
	import { statLink } from '$lib/stats-links';
	import type { Drill, StatsFilter } from '$lib/stats-query';
	import Coverage from './Coverage.svelte';
	import { ANCHOR, toPublic } from '$lib/urls';

	let { stats, filter }: { stats: ReturnType<typeof rhythmStats>; filter: StatsFilter } = $props();

	const text = nl.stats.rhythm;
	const list = (drill: Drill) => statLink(filter, drill);
	const newestMonths = $derived([...stats.months].reverse());
	const month = (value: string) => value.split('-').reverse().join('-');
	const weekday = (value: number) => text.weekdayNames[value - 1];
	const hour = (value: number) => text.hourValue.replace('{hour}', String(value).padStart(2, '0'));
</script>

<section id={ANCHOR.rhythm} aria-labelledby="rhythm-heading">
	<h2 id="rhythm-heading">{text.heading}</h2>
	<Coverage coverage={stats.coverage} {filter} has="date" />
	<StatTable
		caption={text.seasons}
		columns={[
			nl.stats.season,
			nl.stats.matches,
			nl.matches.disciplines.outdoor,
			nl.matches.disciplines.indoor,
			nl.stats.unknown
		]}
		rows={stats.seasons.map((row) => ({
			key: row.key,
			cells: [
				textCell(row.label),
				countCell(row.count, list({ dseason: row.key })),
				...(['outdoor', 'indoor', 'unknown'] as const).map((ddiscipline) =>
					countCell(row[ddiscipline], list({ dseason: row.key, ddiscipline }))
				)
			]
		}))}
	/>
	{#if stats.months.length > 0}
		<h3>{text.months}</h3>
		<BarChart
			bars={newestMonths.map((row) => ({
				key: row.month,
				label: month(row.month),
				value: row.count,
				text: String(row.count)
			}))}
		/>
		<StatTable
			caption={text.months}
			columns={[text.month, nl.stats.matches]}
			rows={newestMonths.map((row) => ({
				key: row.month,
				cells: [
					{ text: month(row.month), sort: row.month },
					countCell(row.count, list({ month: row.month }))
				]
			}))}
		/>
		<StatTable
			caption={text.busiest}
			columns={[text.day, nl.stats.matches]}
			rows={stats.busiest.days.map((day) => ({
				key: day,
				cells: [dateCell(day), countCell(stats.busiest.count, list({ day }))]
			}))}
		/>
		<p>
			{text.multi}
			{stats.multi.days}, {text.multiMatches}
			<a href={resolve(toPublic(`/matches?${list({ days: 'multi' })}`) as '/')}>
				{stats.multi.matches}
			</a>
		</p>
		<h3>{text.weekdays}</h3>
		<BarChart
			bars={stats.weekdays.map((row) => ({
				key: String(row.weekday),
				label: weekday(row.weekday),
				value: row.count,
				text: String(row.count)
			}))}
		/>
		<StatTable
			caption={text.weekdays}
			columns={[text.weekday, nl.stats.matches]}
			rows={stats.weekdays.map((row) => ({
				key: String(row.weekday),
				cells: [
					{ text: weekday(row.weekday), sort: row.weekday },
					countCell(row.count, list({ weekday: row.weekday }))
				]
			}))}
		/>
	{/if}
	<Coverage coverage={stats.kickoffCoverage} {filter} has="kickoff" />
	{#if stats.hours.length > 0}
		<h3>{text.hours}</h3>
		<BarChart
			bars={stats.hours.map((row) => ({
				key: String(row.hour),
				label: hour(row.hour),
				value: row.count,
				text: String(row.count)
			}))}
		/>
		<StatTable
			caption={text.hours}
			columns={[text.hour, nl.stats.matches]}
			rows={stats.hours.map((row) => ({
				key: String(row.hour),
				cells: [
					{ text: hour(row.hour), sort: row.hour },
					countCell(row.count, list({ hour: row.hour }))
				]
			}))}
		/>
	{/if}
	{#if stats.gaps.longest}
		{@const longest = stats.gaps.longest}
		<h3>{text.gaps}</h3>
		<p>{text.averageGap} {formatAverage(stats.gaps.average.value!)}</p>
		<p>
			{text.longestGap}
			{longest.days}
			(<a href={resolve(toPublic(`/matches/${longest.from.matchId}`) as '/')}>
				{formatDate(longest.from.date)}
			</a>
			-
			<a href={resolve(toPublic(`/matches/${longest.to.matchId}`) as '/')}>
				{formatDate(longest.to.date)}
			</a>)
		</p>
	{/if}
</section>
