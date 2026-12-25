<script lang="ts">
	import {
		changeText,
		fromText,
		itemNames,
		measureText,
		sourceLine
	} from '$lib/components/feedback-text';
	import ReportTable from '$lib/components/ReportTable.svelte';
	import { formatDate, formatGap } from '$lib/format';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import type { Report } from '$lib/server/stats/report';
	import QuoteList from './QuoteList.svelte';
	import { basedOn } from './text';

	// The automated summary of the feedback page, without the matches behind each number.
	let {
		summary,
		previousSeason
	}: { summary: NonNullable<Report['summary']>; previousSeason: string } = $props();

	const text = nl.feedback;
	const items = nl.matches.items;
	const previous = $derived(fill(text.currentSeason, { season: previousSeason }));

	type Quotes = NonNullable<typeof summary.quotes>;
	const formNote = (note: Quotes['formNotes'][number]) => ({
		key: note.key,
		source: sourceLine(
			note.source === 'tournament'
				? nl.detail.tournament
				: note.source === 'other'
					? null
					: nl.matches.sources[note.source],
			note.author,
			note.tournament ?? (note.date ? formatDate(note.date) : text.noDate)
		),
		text: note.text
	});
	const typed = (entry: Quotes['tops'][number]) => ({
		key: entry.id,
		source: sourceLine(
			formatDate(entry.date),
			fromText(entry.from, entry.fromName),
			entry.item && items[entry.item]
		),
		text: entry.text
	});
</script>

<section aria-labelledby="report-summary">
	<h2 id="report-summary">{nl.report.sections.summary}</h2>
	<p>{nl.report.summaryHint}</p>
	<p>{basedOn(nl.report.fields.grades, summary.coverage.grades)}</p>
	<p>{basedOn(nl.report.fields.items, summary.coverage.items)}</p>

	<ReportTable
		caption={text.overall}
		columns={[text.now, previous, text.change]}
		rows={[
			[
				measureText(summary.overall.current),
				measureText(summary.overall.previous),
				changeText(summary.overall.change)
			]
		]}
	/>

	<h3>{text.itemsHeading}</h3>
	<p>{nl.report.itemsHint}</p>
	{#if summary.extremes.state === 'named'}
		<p>{fill(text.strongest, { items: itemNames(summary.extremes.strongest) })}</p>
		<p>{fill(text.weakest, { items: itemNames(summary.extremes.weakest) })}</p>
	{:else}
		<p>{summary.extremes.state === 'equal' ? text.equal : text.extremesTooLittle}</p>
	{/if}
	<ReportTable
		caption={text.itemsHeading}
		columns={[nl.stats.items.item, text.now, previous, text.change, text.self]}
		rows={summary.items.map((row) => [
			items[row.item],
			measureText(row.current),
			measureText(row.previous),
			changeText(row.change),
			measureText(row.self)
		])}
	/>

	<ReportTable
		caption={text.selfMinus}
		columns={[nl.stats.grades.source, nl.feedback.change]}
		rows={summary.selfMinus.map((row) => [
			nl.matches.sources[row.source],
			measureText(row, formatGap)
		])}
	/>

	<p>{fill(text.counts, summary.counts)}</p>
	{#if summary.quotes}
		<QuoteList heading={text.formNotes} entries={summary.quotes.formNotes.map(formNote)} />
		<QuoteList heading={text.tops} entries={summary.quotes.tops.map(typed)} />
		<QuoteList heading={text.tips} entries={summary.quotes.tips.map(typed)} />
	{:else}
		<p>{nl.report.quotesLeftOut}</p>
	{/if}
</section>
