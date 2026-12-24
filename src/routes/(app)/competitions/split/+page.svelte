<script lang="ts">
	import { resolve } from '$app/paths';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import ManageNav from '$lib/components/ManageNav.svelte';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import { MAX_NAME, MAX_SHORT } from '$lib/match-form';
	import { toPublic } from '$lib/urls';

	let { data, form } = $props();

	const text = nl.cupSplit;
	const errorText = $derived(
		form?.error === 'invalid'
			? text.invalid
			: form?.error === 'nothing'
				? text.nothing
				: form?.error
					? text.countChanged
					: null
	);
</script>

<svelte:head>
	<title>{text.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<p><a href={resolve(toPublic('/competitions') as '/')}>{text.back}</a></p>
	<h1>{text.heading}</h1>
	<ManageNav />
	<p>{text.intro}</p>

	{#if errorText}
		<ErrorSummary problems={[{ text: errorText }]} />
	{:else if data.done !== null}
		<p class="notice" role="status">{fill(text.done, { count: data.done })}</p>
	{/if}

	{#if data.groups.length === 0}
		<p>{text.none}</p>
	{:else}
		<p class="notice">{text.warning}</p>
		<form method="POST" action={toPublic('?/apply')}>
			{#each data.groups as group (group.competitionId)}
				<fieldset>
					<legend>
						{fill(text.group, { name: group.name, season: group.season, count: group.count })}
					</legend>
					<input type="hidden" name="group" value={group.competitionId} />
					<input type="hidden" name={`count.${group.competitionId}`} value={group.count} />
					{#if !group.suggestion}<p class="hint">{text.noSuggestion}</p>{/if}
					<div class="field">
						<label for={`name-${group.competitionId}`}>{text.competition}</label>
						<input
							id={`name-${group.competitionId}`}
							name={`name.${group.competitionId}`}
							type="text"
							maxlength={MAX_NAME}
							value={group.suggestion?.competition ?? ''}
						/>
					</div>
					<div class="field">
						<label for={`round-${group.competitionId}`}>{text.round}</label>
						<input
							id={`round-${group.competitionId}`}
							name={`round.${group.competitionId}`}
							type="text"
							maxlength={MAX_SHORT}
							value={group.suggestion?.round ?? ''}
						/>
					</div>
				</fieldset>
			{/each}
			<button class="button block" type="submit">{text.submit}</button>
		</form>
	{/if}
</main>

<style>
	fieldset {
		min-width: 0;
		margin: 0 0 var(--space);
		padding: 0.5rem var(--space);
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
		overflow-wrap: anywhere;
	}

	.hint {
		margin-bottom: 0.5rem;
	}

	legend {
		padding: 0 0.25rem;
		font-weight: 600;
	}
</style>
