<script lang="ts">
	import MatchForm from '$lib/components/MatchForm.svelte';
	import { nl } from '$lib/i18n/nl';

	let { data, form } = $props();
</script>

<svelte:head>
	<title>{nl.matches.editTitle} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{nl.matches.editTitle}</h1>

	{#if data.already && !form}
		<p class="notice" role="status">{nl.matches.already}</p>
	{/if}

	{#key data.values.id}
		<MatchForm
			mode="edit"
			userId={data.userId}
			initial={form ? { ...data.values, ...form.values } : data.values}
			storedValues={data.values}
			storedNotes={data.notes}
			serverErrors={form?.errors}
			suggestions={data.suggestions}
			tournamentGrades={data.tournamentGrades}
			tournamentNotes={data.tournamentNotes}
			storedSeason={data.seasonLabel}
			storedStatus={data.storedStatus}
			storedGrades={data.stored}
		/>
	{/key}
</main>
