<script lang="ts">
	import { resolve } from '$app/paths';
	import FeedbackQuote from '$lib/components/FeedbackQuote.svelte';
	import MatchLinks from '$lib/components/MatchLinks.svelte';
	import { formatAverage, formatGap } from '$lib/format';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import type { Measure, summarise } from '$lib/server/stats/summary';
	import type { ComponentProps } from 'svelte';
	import { toPublic } from '$lib/urls';

	// The automated part of the feedback page: every number with its n and its matches.
	type Quoted = ComponentProps<typeof FeedbackQuote>['entry'];
	let {
		summary,
		labels,
		periodLabel,
		previousLabel
	}: {
		summary: Omit<ReturnType<typeof summarise>, 'tops' | 'tips' | 'entries'> & {
			tops: Quoted[];
			tips: Quoted[];
		};
		labels: Record<string, string>;
		periodLabel: string;
		previousLabel: string;
	} = $props();

	const text = nl.feedback;
	const items = nl.matches.items;
	const shown = (measure: Measure, format = formatAverage) =>
		measure.value === null
			? fill(text.tooLittleN, { n: measure.n })
			: fill(text.value, { value: format(measure.value), n: measure.n });
	const changed = (value: number | null) => (value === null ? text.tooLittle : formatGap(value));
	const names = (keys: readonly (keyof typeof items)[]) => keys.map((key) => items[key]).join(', ');
	const total = $derived(summary.matches.length);
	const coverage = $derived([
		{ template: text.coverageGrades, ids: summary.coverage.grades },
		{ template: text.coverageItems, ids: summary.coverage.items },
		{ template: text.coverageNotes, ids: summary.coverage.notes }
	]);
	const itemMatches = (keys: readonly string[]) => [
		...new Set(
			summary.items.filter((row) => keys.includes(row.item)).flatMap((row) => row.current.matchIds)
		)
	];
</script>

<section aria-labelledby="automatic">
	<h2 id="automatic">{text.automatic}</h2>
	<p class="hint">{text.automaticHint}</p>
	<p>{fill(text.period, { period: periodLabel })}</p>
	<p>{fill(text.previousPeriod, { period: previousLabel })}</p>
	{#if summary.undated > 0}
		<p class="notice">
			{summary.undated === 1 ? text.undatedOne : fill(text.undatedMany, { count: summary.undated })}
		</p>
	{/if}

	<h3>{text.coverage}</h3>
	<p>{fill(text.coverageMatches, { count: total })}</p>
	<MatchLinks ids={summary.matches} {labels} label={text.matches} />
	{#each coverage as row (row.template)}
		<p>{fill(row.template, { count: row.ids.length, total })}</p>
		<MatchLinks ids={row.ids} {labels} label={text.matches} />
	{/each}

	<h3>{text.overall}</h3>
	<dl>
		<dt>{text.now}</dt>
		<dd>{shown(summary.overall.current)}</dd>
		<dt>{text.before}</dt>
		<dd>{shown(summary.overall.previous)}</dd>
		<dt>{text.change}</dt>
		<dd>{changed(summary.overall.change)}</dd>
	</dl>
	<MatchLinks ids={summary.overall.current.matchIds} {labels} label={text.matches} />
	<MatchLinks ids={summary.overall.previous.matchIds} {labels} label={text.previousMatches} />

	<h3>{text.itemsHeading}</h3>
	<p class="hint">{text.itemsHint}</p>
	{#if summary.extremes.state === 'named'}
		<p>{fill(text.strongest, { items: names(summary.extremes.strongest) })}</p>
		<MatchLinks ids={itemMatches(summary.extremes.strongest)} {labels} label={text.matches} />
		<p>{fill(text.weakest, { items: names(summary.extremes.weakest) })}</p>
		<MatchLinks ids={itemMatches(summary.extremes.weakest)} {labels} label={text.matches} />
	{:else}
		<p>{summary.extremes.state === 'equal' ? text.equal : text.extremesTooLittle}</p>
	{/if}
	{#each summary.items as row (row.item)}
		<h4>{items[row.item]}</h4>
		<dl>
			<dt>{text.now}</dt>
			<dd>{shown(row.current)}</dd>
			<dt>{text.before}</dt>
			<dd>{shown(row.previous)}</dd>
			<dt>{text.change}</dt>
			<dd>{changed(row.change)}</dd>
			<dt>{text.self}</dt>
			<dd>{shown(row.self)}</dd>
		</dl>
		<MatchLinks ids={row.current.matchIds} {labels} label={text.matches} />
		<MatchLinks ids={row.previous.matchIds} {labels} label={text.previousMatches} />
		<MatchLinks ids={row.self.matchIds} {labels} label={text.selfMatches} />
	{/each}

	<h3>{text.selfMinus}</h3>
	{#each summary.selfMinus as row (row.source)}
		<dl class="pair">
			<dt>{nl.matches.sources[row.source]}</dt>
			<dd>{shown(row, formatGap)}</dd>
		</dl>
		<MatchLinks ids={row.matchIds} {labels} label={text.matches} />
	{/each}

	<h3>{text.formNotes}</h3>
	{#if summary.formNotes.length === 0}
		<p>{text.none}</p>
	{/if}
	<ul>
		{#each summary.formNotes as note (note.key)}
			<li>
				<!-- Joined here, so a note without a source never starts with a separator. -->
				<p class="hint">
					{[
						note.source === 'tournament'
							? nl.detail.tournament
							: note.source === 'other'
								? null
								: nl.matches.sources[note.source],
						note.author,
						note.matchId === null ? note.match : (note.date ?? text.noDate)
					]
						.filter(Boolean)
						.join(' · ')}
				</p>
				<blockquote class="written">{note.note}</blockquote>
				{#if note.matchId === null}
					<MatchLinks ids={note.matchIds} {labels} label={text.matches} />
				{:else}
					<a href={resolve(toPublic(`/matches/${note.matchId}`) as '/')}>{labels[note.matchId]}</a>
				{/if}
			</li>
		{/each}
	</ul>

	{#each [{ heading: text.tops, entries: summary.tops }, { heading: text.tips, entries: summary.tips }] as group (group.heading)}
		<h3>{group.heading}</h3>
		{#if group.entries.length === 0}
			<p>{text.none}</p>
		{/if}
		<ul>
			{#each group.entries as entry (entry.id)}
				<li><FeedbackQuote {entry} /></li>
			{/each}
		</ul>
	{/each}
	<p>{fill(text.counts, summary.counts)}</p>
</section>

<style>
	section {
		padding: 0.75rem;
		border: 2px solid var(--color-primary);
		border-radius: 0.5rem;
		background: var(--color-surface);
	}

	h2 {
		margin: 0;
		font-size: 1.25rem;
	}

	h3 {
		margin: var(--space) 0 0.25rem;
		font-size: 1.1rem;
	}

	h4 {
		margin: 0.75rem 0 0.25rem;
		font-size: 1rem;
	}

	p {
		margin: 0.25rem 0;
	}

	dl {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
		gap: 0.1rem var(--space);
		margin: 0;
	}

	dt {
		color: var(--color-text-muted);
	}

	/* A source name can be one long word: the value goes below it, not over it. */
	.pair {
		display: block;
		margin-top: 0.25rem;
	}

	dd {
		margin: 0;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		margin-bottom: var(--space);
	}

	blockquote {
		margin: 0;
		padding-left: 0.75rem;
		border-left: 3px solid var(--color-primary);
	}

	li > a {
		display: inline-block;
		padding: 0.5rem 0;
		color: var(--color-primary);
		font-weight: 600;
	}
</style>
