<script lang="ts">
	import { resolve } from '$app/paths';
	import CompetitionFields from '$lib/components/CompetitionFields.svelte';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import ManageNav from '$lib/components/ManageNav.svelte';
	import { problemsOf } from '$lib/competition-form';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let { data, form } = $props();

	const text = nl.manage.competitions;
	const item = $derived(data.competition);
	const tournament = $derived(item.scope === 'international');
	const problems = $derived(problemsOf(form?.errors));
	const stored = $derived({
		name: item.name,
		season: item.seasonId ?? '',
		scope: item.scope,
		discipline: item.discipline ?? '',
		level: item.level ?? '',
		classGroup: item.classGroup ?? ''
	});
</script>

<svelte:head>
	<title>{item.name} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{item.name}</h1>
	<ManageNav />
	<p><a class="back" href={resolve(toPublic('/competitions') as '/')}>{text.back}</a></p>

	{#if form}
		{#key form}<ErrorSummary {problems} />{/key}
	{:else if data.done}
		<p class="notice" role="status">{text.done[data.done]}</p>
	{/if}

	<p>
		{fill(text.matches, { count: item.matches })}
		{#if item.archived}· <strong>{text.archived}</strong>{/if}
	</p>
	<p class="hint about">{tournament ? text.tournamentHint : text.renameHint}</p>

	<form method="POST" action={toPublic('?/save')}>
		{#key data.competition}
			<CompetitionFields
				values={form?.form === 'save' ? form.values : stored}
				errors={form?.errors}
				seasons={data.seasons}
				levels={data.levels}
				{tournament}
			/>
		{/key}
		<button class="button block" type="submit">{nl.manage.save}</button>
	</form>

	<form
		class="archive"
		method="POST"
		action={toPublic(item.archived ? '?/unarchive' : '?/archive')}
	>
		<p class="hint">{text.archiveHint}</p>
		<button class="button secondary block" type="submit">
			{item.archived ? text.unarchive : text.archive}
		</button>
	</form>
</main>

<style>
	.back {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
	}

	.about {
		margin-bottom: var(--space);
	}

	.archive {
		margin-top: calc(var(--space) * 2);
	}
</style>
