<script lang="ts">
	import { resolve } from '$app/paths';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import TournamentSuggestion from '$lib/components/TournamentSuggestion.svelte';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let { data, form } = $props();

	const text = nl.tournaments.backfill;
</script>

<svelte:head>
	<title>{text.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<p><a class="back" href={resolve(toPublic('/tournaments') as '/')}>{nl.tournaments.back}</a></p>
	<h1>{text.title}</h1>
	<p>{text.intro}</p>
	<p class="notice">{text.undoNotice}</p>

	{#if form?.problem}
		<ErrorSummary problems={[{ text: text.errors[form.problem] }]} />
	{:else if data.saved}
		<p class="notice" role="status">{text.done}</p>
	{/if}

	{#if data.matches.length === 0}
		<p>{text.none}</p>
	{:else}
		<form method="POST" action={toPublic('?/confirm')}>
			{#each data.matches as item (item.matchId)}
				<input type="hidden" name={`revision.${item.ref}`} value={item.revision} />
				<TournamentSuggestion
					suggestion={item}
					match={[item.title, item.dateText].filter(Boolean).join(', ')}
					named={item.named}
				/>
			{/each}
			<button class="button block" type="submit">{text.confirm}</button>
		</form>
	{/if}
</main>

<style>
	.back {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
	}

	main {
		overflow-wrap: anywhere;
	}
</style>
