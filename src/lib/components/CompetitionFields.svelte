<script lang="ts">
	import { MAX_COMPETITION, MAX_LEVEL, LOCAL_SCOPES } from '$lib/competition-form';
	import { CLASS_GROUPS, DISCIPLINES } from '$lib/enums';
	import { nl } from '$lib/i18n/nl';
	import { groupName } from './stats/cells';
	import SelectField from './SelectField.svelte';
	import TextField from './TextField.svelte';

	// The fields of a competition. A tournament has its name, season and scope fixed.
	let {
		values,
		errors = {},
		seasons,
		levels,
		tournament = false
	}: {
		values: Record<string, string>;
		errors?: Record<string, string>;
		seasons: { id: string; label: string }[];
		levels: string[];
		tournament?: boolean;
	} = $props();

	const text = nl.manage.competitions;
</script>

{#if !tournament}
	<TextField
		id="name"
		label={text.name}
		value={values.name}
		error={errors.name}
		maxlength={MAX_COMPETITION}
	/>
	<SelectField
		id="season"
		label={text.season}
		choices={seasons.map((season) => ({ value: season.id, label: season.label }))}
		value={values.season}
		empty={nl.manage.choose}
		error={errors.season}
	/>
	<SelectField
		id="scope"
		label={text.scope}
		choices={LOCAL_SCOPES.map((value) => ({ value, label: nl.matchList.scopes[value] }))}
		value={values.scope}
		error={errors.scope}
	/>
{/if}
<SelectField
	id="discipline"
	label={text.discipline}
	choices={DISCIPLINES.map((value) => ({ value, label: nl.matches.disciplines[value] }))}
	value={values.discipline}
	empty={text.both}
	error={errors.discipline}
/>
<TextField
	id="level"
	label={text.level}
	value={values.level}
	hint={text.levelHint}
	error={errors.level}
	maxlength={MAX_LEVEL}
	list="levels"
/>
<datalist id="levels">
	{#each levels as level (level)}<option value={level}></option>{/each}
</datalist>
<SelectField
	id="classGroup"
	label={text.group}
	choices={CLASS_GROUPS.map((value) => ({ value, label: groupName(value) }))}
	value={values.classGroup}
	empty={text.groupDerived}
	error={errors.classGroup}
/>
