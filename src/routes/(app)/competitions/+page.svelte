<script lang="ts">
	import { resolve } from '$app/paths';
	import CompetitionFields from '$lib/components/CompetitionFields.svelte';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import ManageNav from '$lib/components/ManageNav.svelte';
	import SelectField from '$lib/components/SelectField.svelte';
	import { groupName } from '$lib/components/stats/cells';
	import { problemsOf } from '$lib/competition-form';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import { publicName, toPublic } from '$lib/urls';

	let { data, form } = $props();

	const text = nl.manage.competitions;
	const problems = $derived(problemsOf(form?.errors));

	const details = (item: (typeof data.competitions)[number]) =>
		[
			item.season ?? text.noSeason,
			nl.matchList.scopes[item.scope],
			item.discipline ? nl.matches.disciplines[item.discipline] : null,
			item.level,
			item.classGroup ? groupName(item.classGroup) : null
		]
			.filter(Boolean)
			.join(' · ');
</script>

<svelte:head>
	<title>{text.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{text.title}</h1>
	<ManageNav />
	<p><a href={resolve(toPublic('/competitions/split') as '/')}>{nl.cupSplit.link}</a></p>

	{#if form}
		{#key form}<ErrorSummary {problems} />{/key}
	{:else if data.created}
		<p class="notice" role="status">{text.done.created}</p>
	{/if}

	<form method="GET">
		<SelectField
			id="filter-season"
			name={publicName('season')}
			label={text.filter}
			choices={data.seasons.map((season) => ({ value: season.id, label: season.label }))}
			value={data.season}
			empty={text.allSeasons}
		/>
		<button class="button secondary" type="submit">{text.show}</button>
	</form>

	<h2>{text.list}</h2>
	{#if data.competitions.length === 0}
		<p>{data.season ? text.noneInSeason : text.none}</p>
	{:else}
		<ul>
			{#each data.competitions as item (item.id)}
				<li>
					<a href={resolve(toPublic(`/competitions/${item.id}`) as '/')}>{item.name}</a>
					<span class="line">{details(item)}</span>
					<span class="line">
						{fill(text.matches, { count: item.matches })}
						{#if item.archived}· <strong>{text.archived}</strong>{/if}
					</span>
				</li>
			{/each}
		</ul>
	{/if}

	<h2>{text.createHeading}</h2>
	{#if data.seasons.length === 0}
		<p><a href={resolve(toPublic('/seasons') as '/')}>{text.needSeason}</a></p>
	{:else}
		<form method="POST" action={toPublic('?/create')}>
			<CompetitionFields
				values={form?.values ?? { season: data.season || data.seasons[0].id, scope: 'national' }}
				errors={form?.errors}
				seasons={data.seasons}
				levels={data.levels}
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

	li a {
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
