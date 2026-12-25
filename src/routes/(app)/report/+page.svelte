<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import CardsSection from '$lib/components/report/CardsSection.svelte';
	import GradesSection from '$lib/components/report/GradesSection.svelte';
	import MatchesSection from '$lib/components/report/MatchesSection.svelte';
	import PeriodSection from '$lib/components/report/PeriodSection.svelte';
	import PointsSection from '$lib/components/report/PointsSection.svelte';
	import ReportForm from '$lib/components/report/ReportForm.svelte';
	import SummarySection from '$lib/components/report/SummarySection.svelte';
	import TournamentsSection from '$lib/components/report/TournamentsSection.svelte';
	import { formatDate } from '$lib/format';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';

	let { data } = $props();

	const text = nl.report;
	const report = $derived(data.report);
	const heading = $derived(fill(text.heading, { season: report.season }));
	const period = $derived.by(() => {
		const { from, to } = data.filter;
		if (from && to) return fill(text.range, { from: formatDate(from), to: formatDate(to) });
		if (from) return fill(text.since, { date: formatDate(from) });
		if (to) return fill(text.until, { date: formatDate(to) });
		return text.wholeSeason;
	});

	// Printing needs a script; without one the browser's own menu does the same.
	let ready = $state(false);
	// The address whose choices were changed but not applied: printing then would give the old ones,
	// for instance with names that have just been unticked.
	let changedAt = $state<string | null>(null);
	const stale = $derived(changedAt === page.url.search);
	onMount(() => {
		ready = true;
	});
</script>

<svelte:head>
	<!-- Without the app name: the title is the file name of the PDF and may be printed. -->
	<title>{heading}</title>
</svelte:head>

<main>
	<div class="no-print">
		<!-- Rebuilt for every address. -->
		<div onchange={() => (changedAt = page.url.search)}>
			{#key page.url.search}
				<ReportForm {data} />
			{/key}
		</div>
		{#if data.rangeError}
			<p class="notice" role="alert">{nl.feedback.rangeError}</p>
		{/if}
		{#if ready}
			<p>
				<button
					class="button block"
					type="button"
					disabled={stale}
					aria-describedby={stale ? 'print-stale' : undefined}
					onclick={() => window.print()}
				>
					{text.print}
				</button>
			</p>
		{/if}
		<p class="hint" id="print-stale" role="status">{stale ? text.printStale : ''}</p>
		<p class="hint">{text.printHint}</p>
	</div>

	<article class="report">
		<h1>{heading}</h1>
		<p>{fill(text.period, { period })}</p>
		<p>
			{fill(text.discipline, {
				discipline: data.filter.discipline
					? nl.matches.disciplines[data.filter.discipline]
					: nl.stats.all
			})}
		</p>
		<p>{fill(text.total, { count: report.total })}</p>
		<p>{fill(text.created, { date: formatDate(data.created) })}</p>
		<p><strong>{text.unofficial}</strong></p>

		{#if report.period}
			<PeriodSection period={report.period} />
		{/if}
		{#if report.matches}
			<MatchesSection matches={report.matches} />
		{/if}
		{#if report.tournaments}
			<TournamentsSection tournaments={report.tournaments} />
		{/if}
		{#if report.grades}
			<GradesSection
				grades={report.grades}
				previousSeason={report.previousSeason}
				minMatches={data.minMatches}
			/>
		{/if}
		{#if report.cards}
			<CardsSection cards={report.cards} />
		{/if}
		{#if report.points}
			<PointsSection points={report.points} />
		{/if}
		{#if report.summary}
			<SummarySection summary={report.summary} previousSeason={report.previousSeason} />
		{/if}
	</article>
</main>

<style>
	.report :global(h2) {
		margin: calc(var(--space) * 1.5) 0 0.5rem;
		color: var(--color-primary);
		font-size: 1.25rem;
	}

	.report :global(h3) {
		margin: var(--space) 0 0.25rem;
		font-size: 1.1rem;
	}

	.report :global(p) {
		margin: 0.25rem 0;
		overflow-wrap: anywhere;
	}

	/* A line under a table belongs to that table, not to the caption after it. */
	.report :global(.scroll + p) {
		margin: -0.75rem 0 var(--space);
	}

	.report :global(ul) {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.report :global(li) {
		margin-bottom: 0.75rem;
	}

	.report :global(blockquote) {
		margin: 0;
		padding-left: 0.75rem;
		border-left: 3px solid var(--color-primary);
	}
</style>
