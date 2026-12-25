<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { FEEDBACK_SOURCES, type FeedbackSource } from '$lib/feedback-items';
	import { formatDate } from '$lib/format';
	import { nl } from '$lib/i18n/nl';
	import type { feedbackStats } from '$lib/server/stats/feedback';
	import { statLink } from '$lib/stats-links';
	import { statsSearch, type StatsFilter } from '$lib/stats-query';
	import Coverage from './Coverage.svelte';
	import { ANCHOR, publicName, publicValue, toPublic } from '$lib/urls';

	let {
		stats,
		filter,
		search
	}: {
		stats: ReturnType<typeof feedbackStats>;
		filter: StatsFilter;
		search: { q?: string; source?: FeedbackSource };
	} = $props();

	const text = nl.stats.feedback;
	const SHOWN = 10;
	let expanded = $state(false);
	// Without JavaScript there is no button and every entry is shown.
	let ready = $state(false);
	onMount(() => {
		ready = true;
	});
	const matched = $derived(
		statLink(
			filter,
			search.q || search.source ? { nq: search.q, nsrc: search.source } : { has: 'note' }
		)
	);
</script>

<section id={ANCHOR.feedback} aria-labelledby="feedback-heading">
	<h2 id="feedback-heading">{text.heading}</h2>
	<!-- A plain GET form that keeps the filters. Rebuilt for every address. -->
	{#key page.url.search}
		<form method="GET" role="search">
			<div class="field">
				<label for="q">{text.search}</label>
				<input type="search" id="q" name={publicName('q')} maxlength="200" value={search.q ?? ''} />
			</div>
			<div class="field">
				<label for="source">{text.source}</label>
				<select id="source" name={publicName('source')}>
					<option value="">{nl.stats.all}</option>
					{#each FEEDBACK_SOURCES as source (source)}
						<option value={publicValue('source', source)} selected={source === search.source}>
							{nl.history.sources[source]}
						</option>
					{/each}
				</select>
			</div>
			{#each Object.entries(filter) as [name, value] (name)}
				<input type="hidden" name={publicName(name)} value={publicValue(name, String(value))} />
			{/each}
			<button class="button" type="submit">{text.submit}</button>
		</form>
	{/key}
	<Coverage coverage={stats.coverage} {filter} has="note" />
	{#if stats.entries.length === 0}
		<p>{text.none}</p>
		{#if search.q || search.source}
			<p>
				<a href={resolve(toPublic(`/stats/feedback?${statsSearch(filter)}`) as '/')}>
					{text.clearSearch}
				</a>
			</p>
		{/if}
	{:else}
		<p>{text.count} {stats.entries.length}</p>
		<p>
			{text.inMatches}
			<a href={resolve(toPublic(`/matches?${matched}`) as '/')}>{stats.matches}</a>
		</p>
		<ul aria-label={text.list}>
			{#each stats.entries as entry, index (entry.key)}
				<li class:extra={ready && !expanded && index >= SHOWN}>
					{#if entry.matchId}
						<a href={resolve(toPublic(`/matches/${entry.matchId}`) as '/')}>
							{entry.date ? formatDate(entry.date) : text.undated}
							{entry.match ?? nl.stats.unnamed}
						</a>
					{:else}
						<h3>{entry.match}</h3>
					{/if}
					<p class="hint">
						{entry.source === 'tournament'
							? nl.detail.tournament
							: nl.history.sources[entry.source]}
						{entry.author ? text.by.replace('{name}', entry.author) : ''}
						{entry.competition ?? ''}
					</p>
					<p class="note">{entry.note}</p>
				</li>
			{/each}
		</ul>
		{#if ready && stats.entries.length > SHOWN}
			<button
				class="button secondary"
				type="button"
				aria-expanded={expanded}
				onclick={() => (expanded = !expanded)}
			>
				{expanded
					? nl.stats.showLess
					: nl.stats.showAll.replace('{count}', String(stats.entries.length))}
			</button>
		{/if}
	{/if}
</section>

<style>
	form {
		margin-bottom: var(--space);
	}

	select {
		width: 100%;
		padding: 0.5rem;
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
		background: var(--color-surface);
		color: var(--color-text);
		font: inherit;
	}

	ul {
		padding: 0;
		list-style: none;
	}

	li {
		margin-bottom: var(--space);
		padding: 0 0.75rem 0.5rem;
		border: 1px solid var(--color-text-muted);
		border-radius: 0.5rem;
		background: var(--color-surface);
		overflow-wrap: anywhere;
	}

	li a {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
	}

	h3 {
		margin: 0.5rem 0 0;
		font-size: 1rem;
	}

	.note {
		margin: 0.25rem 0 0;
		white-space: pre-wrap;
	}

	.extra {
		display: none;
	}
</style>
