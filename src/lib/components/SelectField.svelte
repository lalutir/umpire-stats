<script lang="ts">
	import { nl } from '$lib/i18n/nl';

	// A labelled select of the management forms, with its error next to it.
	let {
		id,
		name = id,
		label,
		choices,
		value = '',
		empty,
		error
	}: {
		id: string;
		name?: string;
		label: string;
		choices: readonly { value: string; label: string }[];
		value?: string;
		/** The text of the empty choice; without it there is none. */
		empty?: string;
		/** Error code, see nl.manage.errors. */
		error?: string;
	} = $props();

	const errors: Record<string, string> = nl.manage.errors;
</script>

<div class="field">
	<label for={id}>{label}</label>
	<select
		{id}
		{name}
		aria-invalid={error ? 'true' : undefined}
		aria-describedby={error ? `${id}-error` : undefined}
	>
		{#if empty !== undefined}
			<option value="" selected={value === ''}>{empty}</option>
		{/if}
		{#each choices as choice (choice.value)}
			<option value={choice.value} selected={choice.value === value}>{choice.label}</option>
		{/each}
	</select>
	{#if error}<p class="field-error" id={`${id}-error`}>{errors[error]}</p>{/if}
</div>
