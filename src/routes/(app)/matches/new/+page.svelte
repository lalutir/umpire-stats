<script lang="ts">
	import { resolve } from '$app/paths';
	import MatchForm from '$lib/components/MatchForm.svelte';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let { data, form } = $props();
</script>

<svelte:head>
	<title>{nl.matches.newTitle} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{nl.matches.newTitle}</h1>

	{#if data.saved && !form}
		<p class="notice" role="status">
			{nl.matches.saved}
			<a href={resolve(toPublic(`/matches/${data.saved}/edit`) as '/')}>{nl.matches.savedLink}</a>
		</p>
	{/if}

	<!-- A new instance (and a new match id) after each save. -->
	{#key data.saved}
		<MatchForm
			mode="new"
			userId={data.userId}
			initial={form?.values ?? data.defaults}
			serverErrors={form?.errors}
			suggestions={data.suggestions}
			tournamentGrades={data.tournamentGrades}
			tournamentNotes={data.tournamentNotes}
		/>
	{/key}
</main>
