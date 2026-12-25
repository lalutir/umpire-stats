<script lang="ts">
	import ReportTable from '$lib/components/ReportTable.svelte';
	import { nl } from '$lib/i18n/nl';
	import type { Report } from '$lib/server/stats/report';
	import { basedOn, countRows } from './text';

	let { matches }: { matches: NonNullable<Report['matches']> } = $props();

	const text = nl.report;
	const column = nl.stats.matches;
	const discipline = (key: 'outdoor' | 'indoor' | 'unknown') => nl.matches.disciplines[key];
</script>

<section aria-labelledby="report-matches">
	<h2 id="report-matches">{text.sections.matches}</h2>
	{#if matches.disciplines.length === 0}
		<p>{nl.stats.noData}</p>
	{:else}
		<ReportTable
			caption={text.byDiscipline}
			columns={[text.fields.discipline, column]}
			rows={matches.disciplines.map((row) => [discipline(row.key), String(row.count)])}
		/>
		<p>{basedOn(text.fields.discipline, matches.coverage.discipline)}</p>
		<ReportTable
			caption={text.byLevel}
			columns={[text.fields.level, column]}
			rows={countRows(matches.levels)}
		/>
		<p>{basedOn(text.fields.level, matches.coverage.level)}</p>
		<ReportTable
			caption={text.byGroup}
			columns={[text.fields.group, column]}
			rows={countRows(matches.groups)}
		/>
		<p>{basedOn(text.fields.group, matches.coverage.group)}</p>
		<ReportTable
			caption={text.byCompetition}
			columns={[text.fields.competitions, column]}
			rows={countRows(matches.competitions)}
		/>
		<p>{basedOn(text.fields.competitions, matches.coverage.competition)}</p>
	{/if}
</section>
