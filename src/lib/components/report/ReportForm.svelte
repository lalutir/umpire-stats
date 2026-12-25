<script lang="ts">
	// What goes into the report. A plain GET form, so it works without JavaScript and the choice is
	// in the address.
	import { DISCIPLINES, type Discipline } from '$lib/enums';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import type { ReportSection } from '$lib/server/stats/report';
	import { publicName, publicValue } from '$lib/urls';

	let {
		data
	}: {
		data: {
			filter: { season: string; discipline?: Discipline; from?: string; to?: string };
			seasons: { id: string; label: string }[];
			sectionKeys: ReportSection[];
			sections: ReportSection[];
			quotes: boolean;
			names: boolean;
		};
	} = $props();

	const text = nl.report;
	const dates = [
		{ name: 'from', label: nl.stats.from },
		{ name: 'to', label: nl.stats.to }
	] as const;
	const toggles = [
		{ name: 'quotes', label: text.quotes },
		{ name: 'names', label: text.names }
	] as const;
</script>

<form method="GET">
	<h2>{text.formHeading}</h2>
	<div class="field">
		<label for="season">{text.season}</label>
		<select id="season" name={publicName('season')}>
			{#each data.seasons as season (season.label)}
				<option value={season.id} selected={season.id === data.filter.season}>
					{fill(nl.feedback.currentSeason, { season: season.label })}
				</option>
			{/each}
		</select>
	</div>
	<div class="field">
		<label for="discipline">{nl.stats.discipline}</label>
		<select id="discipline" name={publicName('discipline')}>
			<option value="">{nl.stats.all}</option>
			{#each DISCIPLINES as value (value)}
				<option
					value={publicValue('discipline', value)}
					selected={value === data.filter.discipline}
				>
					{nl.matches.disciplines[value]}
				</option>
			{/each}
		</select>
	</div>
	{#each dates as date (date.name)}
		<div class="field">
			<label for={date.name}>{date.label}</label>
			<input
				type="date"
				id={date.name}
				name={publicName(date.name)}
				value={data.filter[date.name] ?? ''}
			/>
		</div>
	{/each}
	<fieldset aria-describedby="sections-hint">
		<legend>{text.sectionsLegend}</legend>
		<p class="hint" id="sections-hint">{text.sectionsHint}</p>
		{#each data.sectionKeys as section (section)}
			<label class="choice">
				<input
					type="checkbox"
					name={publicName('section')}
					value={publicValue('section', section)}
					checked={data.sections.includes(section)}
				/>
				{text.sections[section]}
			</label>
		{/each}
	</fieldset>
	<fieldset aria-describedby="free-text">
		<legend>{text.contentLegend}</legend>
		{#each toggles as toggle (toggle.name)}
			<label class="choice">
				<input
					type="checkbox"
					name={publicName(toggle.name)}
					value="1"
					checked={data[toggle.name]}
				/>
				{toggle.label}
			</label>
		{/each}
		<p class="hint" id="free-text">{text.freeText}</p>
	</fieldset>
	<button class="button secondary block" type="submit">{text.apply}</button>
</form>

<style>
	h2 {
		margin: 0 0 var(--space);
		font-size: 1.25rem;
	}

	input[type='date'] {
		width: 100%;
	}
</style>
