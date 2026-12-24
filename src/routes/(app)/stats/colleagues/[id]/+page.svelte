<script lang="ts">
	import { resolve } from '$app/paths';
	import StatTable from '$lib/components/StatTable.svelte';
	import { countCell, dateCell, matchCell, meanCell, textCell } from '$lib/components/stats/cells';
	import Coverage from '$lib/components/stats/Coverage.svelte';
	import StatsFilters from '$lib/components/stats/StatsFilters.svelte';
	import StatsNav from '$lib/components/stats/StatsNav.svelte';
	import { formatAverage, formatGrade } from '$lib/format';
	import { nl } from '$lib/i18n/nl';
	import { statLink } from '$lib/stats-links';
	import { statsSearch, type Drill } from '$lib/stats-query';
	import { ANCHOR, toPublic } from '$lib/urls';

	let { data } = $props();

	const text = nl.stats.colleague;
	const filter = $derived(data.filter);
	const detail = $derived(data.detail);
	const list = (drill: Drill = {}) => statLink(filter, { partner: data.partner.id, ...drill });
	const grade = (value: number | null) => ({
		text: value === null ? nl.stats.none : formatGrade(value),
		sort: value
	});
</script>

<svelte:head>
	<title>{text.title.replace('{name}', data.partner.name)} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{text.title.replace('{name}', data.partner.name)}</h1>
	<StatsNav {filter} current="colleague" />
	<p>
		<a
			class="back"
			href={resolve(toPublic(`/stats?${statsSearch(filter)}#${ANCHOR.colleagues}`) as '/')}
		>
			{text.back}
		</a>
	</p>
	<StatsFilters {filter} options={data.options} path="/stats/colleagues/{data.partner.id}" />

	{#if detail.count === 0}
		<p>{text.empty}</p>
	{:else}
		<p role="status">
			{text.together}
			<a class="back" href={resolve(toPublic(`/matches?${list()}`) as '/')}>{detail.count}</a>
		</p>
		<StatTable
			caption={nl.stats.grades.heading}
			columns={[nl.stats.grades.source, nl.stats.average]}
			rows={[
				{
					key: 'self',
					cells: [textCell(text.self), meanCell(detail.self, list({ source: 'self' }))]
				},
				{
					key: 'partner',
					cells: [textCell(text.given), meanCell(detail.given, list({ source: 'partner' }))]
				}
			]}
		/>
		<Coverage
			coverage={detail.cardCoverage}
			{filter}
			has="cards"
			base={{ partner: data.partner.id }}
		/>
		{#if detail.cards.known > 0}
			<StatTable
				caption={text.cards}
				columns={[nl.stats.cards.colour, nl.stats.count]}
				rows={[
					...(['green', 'yellow', 'red'] as const).map((colour) => ({
						key: colour,
						cells: [
							textCell(nl.stats.cards[colour]),
							countCell(detail.cards[colour], list({ cards: colour }))
						]
					})),
					{
						key: 'average',
						cells: [
							textCell(text.perMatch),
							{
								text: nl.stats.mean
									.replace('{value}', formatAverage(detail.cards.average!))
									.replace('{n}', String(detail.cards.known)),
								sort: detail.cards.average,
								query: list({ has: 'cards' })
							}
						]
					}
				]}
			/>
		{/if}
		<StatTable
			caption={text.list}
			header={1}
			columns={[nl.stats.date, nl.stats.match, text.self, text.given, text.cards]}
			rows={detail.matches.map((row) => ({
				key: row.matchId,
				cells: [
					dateCell(row.date),
					matchCell(row.match, row.matchId),
					grade(row.self),
					grade(row.given),
					{ text: row.cards === null ? nl.stats.unknown : String(row.cards), sort: row.cards }
				]
			}))}
		/>
	{/if}
</main>

<style>
	.back {
		display: inline-flex;
		align-items: center;
		min-width: var(--tap-target);
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
	}

	/* Links in running text look like the other links of the statistics. */
	main :global(section p a) {
		color: var(--color-primary);
		font-weight: 600;
	}
</style>
