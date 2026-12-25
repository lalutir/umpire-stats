<script lang="ts">
	import { resolve } from '$app/paths';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import TournamentFields from '$lib/components/TournamentFields.svelte';
	import { problemsOf } from '$lib/competition-form';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let { data, form } = $props();

	const text = nl.tournaments;
	const problems = $derived(problemsOf(form?.errors));
</script>

<svelte:head>
	<title>{text.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{text.title}</h1>
	<p>
		<a class="action" href={resolve(toPublic('/tournaments/suggestions') as '/')}>
			{text.suggestionsLink}
		</a>
	</p>

	{#if form}
		{#key form}<ErrorSummary {problems} />{/key}
	{:else if data.deleted}
		<p class="notice" role="status">{text.done.deleted}</p>
	{/if}

	<h2>{text.list}</h2>
	{#if data.tournaments.length === 0}
		<p>{text.none}</p>
	{:else}
		<ul>
			{#each data.tournaments as item (item.id)}
				<li>
					<a href={resolve(toPublic(`/tournaments/${item.id}`) as '/')}>{item.name}</a>
					<span class="line">{item.details}</span>
					<span class="line">{fill(text.matches, { count: item.matches })}</span>
				</li>
			{/each}
		</ul>
	{/if}

	<h2>{text.createHeading}</h2>
	{#if data.choices.seasons.length === 0}
		<p><a class="action" href={resolve(toPublic('/seasons') as '/')}>{text.needSeason}</a></p>
	{:else}
		<form method="POST" action={toPublic('?/create')}>
			<TournamentFields
				values={form?.values ?? { season: data.choices.seasons[0].id, scope: 'national' }}
				errors={form?.errors}
				choices={data.choices}
			/>
			<button class="button block" type="submit">{text.create}</button>
		</form>
	{/if}
</main>

<style>
	h2 {
		margin: calc(var(--space) * 1.5) 0 0.5rem;
		font-size: 1.25rem;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		padding: 0.5rem 0;
		border-bottom: 1px solid var(--color-text-muted);
		overflow-wrap: anywhere;
	}

	li a,
	.action {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
	}

	.line {
		display: block;
		color: var(--color-text-muted);
	}
</style>
