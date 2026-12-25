<script lang="ts">
	import ReportTable from '$lib/components/ReportTable.svelte';
	import { formatGrade } from '$lib/format';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import type { Report } from '$lib/server/stats/report';

	let { tournaments }: { tournaments: NonNullable<Report['tournaments']> } = $props();

	const text = nl.report;
</script>

<section aria-labelledby="report-tournaments">
	<h2 id="report-tournaments">{text.sections.tournaments}</h2>
	{#if tournaments.rows.length === 0}
		<p>{text.tournamentsNone}</p>
	{:else}
		<ReportTable
			caption={text.tournamentsCaption}
			columns={[
				nl.stats.international.tournament,
				nl.stats.matches,
				text.days,
				nl.stats.international.grade
			]}
			rows={tournaments.rows.map((row) => [
				row.name,
				String(row.count),
				// Without a date there is no day to count, which is not the same as no days.
				row.days === 0 ? nl.stats.none : String(row.days),
				row.score10 === null ? nl.stats.none : formatGrade(row.score10)
			])}
		/>
		{#if tournaments.days > 0}
			<p>{fill(text.daysTotal, { count: tournaments.days })}</p>
		{/if}
		{#if tournaments.coverage.date.total > 0}
			<p>{fill(text.datesKnown, { ...tournaments.coverage.date })}</p>
		{/if}
	{/if}
	{#if tournaments.coverage.tournament.total > 0}
		<p>{fill(text.tournamentKnown, { ...tournaments.coverage.tournament })}</p>
	{/if}
</section>
