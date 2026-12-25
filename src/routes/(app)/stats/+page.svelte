<script lang="ts">
	import { resolve } from '$app/paths';
	import CardsSection from '$lib/components/stats/CardsSection.svelte';
	import ColleaguesSection from '$lib/components/stats/ColleaguesSection.svelte';
	import CompetitionsSection from '$lib/components/stats/CompetitionsSection.svelte';
	import GradesSection from '$lib/components/stats/GradesSection.svelte';
	import JumpMenu from '$lib/components/stats/JumpMenu.svelte';
	import ScorelinesSection from '$lib/components/stats/ScorelinesSection.svelte';
	import TeamsSection from '$lib/components/stats/TeamsSection.svelte';
	import StatsFilters from '$lib/components/stats/StatsFilters.svelte';
	import StatsNav from '$lib/components/stats/StatsNav.svelte';
	import { nl } from '$lib/i18n/nl';
	import { statLink } from '$lib/stats-links';
	import { statsSearch } from '$lib/stats-query';
	import { ANCHOR, toPublic } from '$lib/urls';

	let { data } = $props();

	const text = nl.stats;
	const filter = $derived(data.filter);
	// Only what the report knows: with a level or class group its numbers would differ.
	const report = $derived(
		statsSearch({
			season: filter.season,
			discipline: filter.discipline,
			from: filter.from,
			to: filter.to
		})
	);
	const menu = $derived([
		{ id: ANCHOR.teams, label: data.club ? text.teams.clubHeading : text.teams.heading },
		{ id: ANCHOR.scorelines, label: text.scorelines.heading },
		{ id: ANCHOR.cards, label: text.cards.heading },
		{ id: ANCHOR.grades, label: text.grades.heading },
		{ id: ANCHOR.competitions, label: text.competitions.heading },
		{ id: ANCHOR.colleagues, label: text.colleagues.heading }
	]);
</script>

<svelte:head>
	<title>{text.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{text.title}</h1>

	<StatsNav {filter} current="overview" />
	<StatsFilters
		{filter}
		options={data.options}
		path="/stats"
		keep={data.club ? { club: '1' } : {}}
	/>

	<p role="status">
		{text.totalLabel}
		<a class="total" href={resolve(toPublic(`/matches?${statLink(filter)}`) as '/')}>
			{data.total}
		</a>
	</p>

	<p>
		<a class="report" href={resolve(toPublic(`/report?${report}`) as '/')}>{text.reportLink}</a>
	</p>
	{#if filter.scope || filter.class}
		<p class="hint">{text.reportHint}</p>
	{/if}

	{#if data.total === 0}
		<p>{text.empty}</p>
	{:else}
		<JumpMenu items={menu} />
		<TeamsSection stats={data.teams} {filter} club={data.club} />
		<ScorelinesSection stats={data.scorelines} {filter} />
		<CardsSection stats={data.cards} {filter} />
		<GradesSection stats={data.grades} {filter} />
		<CompetitionsSection stats={data.competitions} {filter} />
		<ColleaguesSection stats={data.colleagues} {filter} />
	{/if}
</main>

<style>
	.total,
	.report {
		display: inline-flex;
		align-items: center;
		min-width: var(--tap-target);
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
	}
</style>
