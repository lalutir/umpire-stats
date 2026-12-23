<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import CardsSection from '$lib/components/stats/CardsSection.svelte';
	import ColleaguesSection from '$lib/components/stats/ColleaguesSection.svelte';
	import CompetitionsSection from '$lib/components/stats/CompetitionsSection.svelte';
	import GradesSection from '$lib/components/stats/GradesSection.svelte';
	import ScorelinesSection from '$lib/components/stats/ScorelinesSection.svelte';
	import TeamsSection from '$lib/components/stats/TeamsSection.svelte';
	import { groupName } from '$lib/components/stats/cells';
	import { nl } from '$lib/i18n/nl';
	import { statLink } from '$lib/stats-links';
	import { statsSearch } from '$lib/stats-query';

	let { data } = $props();

	const text = nl.stats;
	const filter = $derived(data.filter);
	const selects = $derived([
		{ name: 'season', label: text.season, choices: data.options.seasons },
		{
			name: 'discipline',
			label: text.discipline,
			choices: (['outdoor', 'indoor'] as const).map((value) => ({
				value,
				label: nl.matches.disciplines[value]
			}))
		},
		{
			name: 'scope',
			label: text.scope,
			choices: (['national', 'international'] as const).map((value) => ({
				value,
				label: nl.matchList.scopes[value]
			}))
		},
		{
			name: 'class',
			label: text.classGroup,
			choices: data.options.classes.map((value) => ({
				value,
				label: groupName(value)
			}))
		}
	] as const);
	const dates = [
		{ name: 'from', label: text.from },
		{ name: 'to', label: text.to }
	] as const;
	const filtered = $derived(Object.keys(filter).length > 0);
	const menu = $derived([
		{ id: 'teams', label: data.club ? text.teams.clubHeading : text.teams.heading },
		{ id: 'scorelines', label: text.scorelines.heading },
		{ id: 'cards', label: text.cards.heading },
		{ id: 'grades', label: text.grades.heading },
		{ id: 'competitions', label: text.competitions.heading },
		{ id: 'colleagues', label: text.colleagues.heading }
	]);
</script>

<svelte:head>
	<title>{text.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{text.title}</h1>

	<!-- A plain GET form, so the view is in the address. Rebuilt for every address. -->
	{#key page.url.search}
		<details open={filtered}>
			<summary>{text.filters}</summary>
			<form method="GET">
				<div class="grid">
					{#each selects as select (select.name)}
						<div class="field">
							<label for={select.name}>{select.label}</label>
							<select id={select.name} name={select.name}>
								<option value="">{text.all}</option>
								{#each select.choices as choice (choice.value)}
									<option value={choice.value} selected={choice.value === filter[select.name]}>
										{choice.label}
									</option>
								{/each}
							</select>
						</div>
					{/each}
					{#each dates as date (date.name)}
						<div class="field">
							<label for={date.name}>{date.label}</label>
							<input type="date" id={date.name} name={date.name} value={filter[date.name] ?? ''} />
						</div>
					{/each}
				</div>
				{#if data.club}
					<input type="hidden" name="club" value="1" />
				{/if}
				<p class="actions">
					<button class="button" type="submit">{text.apply}</button>
					<a
						class="button secondary"
						href={resolve(`/stats?${statsSearch({}, { club: data.club })}`)}
					>
						{text.clear}
					</a>
				</p>
			</form>
		</details>
	{/key}

	<p role="status">
		{text.totalLabel}
		<a class="total" href={resolve(`/matches?${statLink(filter)}`)}>{data.total}</a>
	</p>

	{#if data.total === 0}
		<p>{text.empty}</p>
	{:else}
		<nav aria-label={text.menu}>
			<ul>
				{#each menu as item (item.id)}
					<li><a href="#{item.id}">{item.label}</a></li>
				{/each}
			</ul>
		</nav>
		<TeamsSection stats={data.teams} {filter} club={data.club} />
		<ScorelinesSection stats={data.scorelines} {filter} />
		<CardsSection stats={data.cards} {filter} />
		<GradesSection stats={data.grades} {filter} />
		<CompetitionsSection stats={data.competitions} {filter} />
		<ColleaguesSection stats={data.colleagues} {filter} />
	{/if}
</main>

<style>
	summary {
		min-height: var(--tap-target);
		padding: 0.5rem 0;
		font-weight: 600;
		cursor: pointer;
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
		column-gap: var(--space);
	}

	select,
	input[type='date'] {
		width: 100%;
		padding: 0.5rem;
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
		background: var(--color-surface);
		color: var(--color-text);
		font: inherit;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.total,
	nav a {
		display: inline-flex;
		align-items: center;
		min-width: var(--tap-target);
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
	}

	/* A wrapping row: six stacked links would push the first statistic off a phone screen. */
	ul {
		display: flex;
		flex-wrap: wrap;
		column-gap: var(--space);
		margin: 0;
		padding: 0;
		list-style: none;
	}
</style>
