<script lang="ts">
	import SelectField from '$lib/components/SelectField.svelte';
	import TextField from '$lib/components/TextField.svelte';
	import { COMPETITION_SCOPES, DISCIPLINES } from '$lib/enums';
	import { nl } from '$lib/i18n/nl';

	// The fields of the create and edit form of a tournament.
	let {
		values = {},
		errors = {},
		choices
	}: {
		values?: Record<string, string>;
		errors?: Record<string, string>;
		choices: {
			seasons: { id: string; label: string }[];
			venues: { id: string; label: string }[];
			competitions: { id: string; label: string }[];
		};
	} = $props();

	const text = nl.tournaments;
	const options = (rows: { id: string; label: string }[]) =>
		rows.map((row) => ({ value: row.id, label: row.label }));
</script>

<TextField id="name" label={text.name} value={values.name} maxlength={120} error={errors.name} />
<SelectField
	id="season"
	label={text.season}
	choices={options(choices.seasons)}
	value={values.season}
	error={errors.season}
/>
<SelectField
	id="discipline"
	label={text.discipline}
	choices={DISCIPLINES.map((value) => ({ value, label: nl.matches.disciplines[value] }))}
	value={values.discipline}
	empty={nl.manage.competitions.both}
	error={errors.discipline}
/>
<SelectField
	id="scope"
	label={text.scope}
	choices={COMPETITION_SCOPES.map((value) => ({ value, label: nl.matchList.scopes[value] }))}
	value={values.scope}
	error={errors.scope}
/>
<SelectField
	id="venue"
	label={text.venue}
	choices={options(choices.venues)}
	value={values.venue}
	empty={text.none_chosen}
	error={errors.venue}
/>
<SelectField
	id="competition"
	label={text.competition}
	choices={options(choices.competitions)}
	value={values.competition}
	empty={text.none_chosen}
	error={errors.competition}
/>
<p class="hint">{text.competitionHint}</p>

<style>
	/* The hint belongs to the select above it and keeps the button below at a distance. */
	p.hint {
		margin: calc(var(--space) * -0.75) 0 var(--space);
	}
</style>
