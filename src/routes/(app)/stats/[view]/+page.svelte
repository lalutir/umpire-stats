<script lang="ts">
	import { resolve } from '$app/paths';
	import BestsSection from '$lib/components/stats/BestsSection.svelte';
	import CalibrationSection from '$lib/components/stats/CalibrationSection.svelte';
	import CoachesSection from '$lib/components/stats/CoachesSection.svelte';
	import CompletenessSection from '$lib/components/stats/CompletenessSection.svelte';
	import FeedbackSection from '$lib/components/stats/FeedbackSection.svelte';
	import InternationalSection from '$lib/components/stats/InternationalSection.svelte';
	import ItemsSection from '$lib/components/stats/ItemsSection.svelte';
	import JumpMenu from '$lib/components/stats/JumpMenu.svelte';
	import MatchCharacterSection from '$lib/components/stats/MatchCharacterSection.svelte';
	import ProgressionSection from '$lib/components/stats/ProgressionSection.svelte';
	import RematchesSection from '$lib/components/stats/RematchesSection.svelte';
	import RoundsSection from '$lib/components/stats/RoundsSection.svelte';
	import RhythmSection from '$lib/components/stats/RhythmSection.svelte';
	import StatsFilters from '$lib/components/stats/StatsFilters.svelte';
	import StatsNav from '$lib/components/stats/StatsNav.svelte';
	import TeamFeedbackSection from '$lib/components/stats/TeamFeedbackSection.svelte';
	import TrendSection from '$lib/components/stats/TrendSection.svelte';
	import VenuesSection from '$lib/components/stats/VenuesSection.svelte';
	import { nl } from '$lib/i18n/nl';
	import { statLink } from '$lib/stats-links';
	import { ANCHOR, toPublic } from '$lib/urls';

	let { data } = $props();

	const text = nl.stats;
	const filter = $derived(data.filter);
	const stats = $derived(data.stats);
	const keep = $derived.by((): Record<string, string> => {
		if (stats.view !== 'feedback') return {};
		const { q, source } = stats.search;
		return { ...(q && { q }), ...(source && { source }) };
	});
	// The pages with several statistics get the same jump menu as the overview.
	const menu = $derived.by(() => {
		if (stats.view === 'development') {
			return [
				{ id: ANCHOR.items, label: text.items.heading },
				{ id: ANCHOR.trend, label: text.trend.heading },
				{ id: ANCHOR.calibration, label: text.calibration.heading },
				{ id: ANCHOR.progression, label: text.progression.heading },
				{ id: ANCHOR.bests, label: text.bests.heading }
			];
		}
		if (stats.view === 'matches') {
			return [
				{ id: ANCHOR.teamFeedback, label: text.teamFeedback.heading },
				{ id: ANCHOR.character, label: text.character.heading },
				{ id: ANCHOR.venues, label: text.venues.heading },
				{ id: ANCHOR.rhythm, label: text.rhythm.heading },
				{ id: ANCHOR.rematches, label: text.rematches.heading },
				{ id: ANCHOR.rounds, label: text.rounds.heading }
			];
		}
		return [];
	});
</script>

<svelte:head>
	<title>{text.views[stats.view]} - {text.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{text.views[stats.view]}</h1>
	<StatsNav {filter} current={stats.view} />
	<StatsFilters {filter} options={data.options} path="/stats/{stats.view}" {keep} />

	<p role="status">
		{text.totalLabel}
		<a class="total" href={resolve(toPublic(`/matches?${statLink(filter)}`) as '/')}>
			{data.total}
		</a>
	</p>

	{#if data.total > 0 && menu.length > 0}
		<JumpMenu items={menu} />
	{/if}

	{#if data.total === 0}
		<p>{text.empty}</p>
	{:else if stats.view === 'development'}
		<ItemsSection stats={stats.items} {filter} />
		<TrendSection stats={stats.trend} {filter} />
		<CalibrationSection stats={stats.calibration} {filter} />
		<ProgressionSection stats={stats.progression} {filter} />
		<BestsSection stats={stats.bests} {filter} />
	{:else if stats.view === 'feedback'}
		<FeedbackSection stats={stats.feedback} {filter} search={stats.search} />
	{:else if stats.view === 'matches'}
		<TeamFeedbackSection stats={stats.teamFeedback} {filter} />
		<MatchCharacterSection stats={stats.character} {filter} />
		<VenuesSection stats={stats.venues} {filter} />
		<RhythmSection stats={stats.rhythm} {filter} />
		<RematchesSection stats={stats.rematches} {filter} />
		<RoundsSection stats={stats.rounds} {filter} />
	{:else if stats.view === 'people'}
		<CoachesSection stats={stats.coaches} {filter} />
	{:else if stats.view === 'international'}
		<InternationalSection stats={stats.international} {filter} />
	{:else}
		<CompletenessSection stats={stats.completeness} {filter} />
	{/if}
</main>

<style>
	.total {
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
