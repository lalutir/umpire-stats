<script lang="ts">
	import { nl } from '$lib/i18n/nl';

	// A labelled input of the management forms, with a hint and its error next to it.
	let {
		id,
		name = id,
		label,
		type = 'text',
		value = '',
		hint,
		error,
		maxlength,
		list
	}: {
		id: string;
		name?: string;
		label: string;
		type?: 'text' | 'date';
		value?: string;
		hint?: string;
		/** Error code, see nl.manage.errors. */
		error?: string;
		maxlength?: number;
		list?: string;
	} = $props();

	const errors: Record<string, string> = nl.manage.errors;
	const described = $derived(
		[hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ')
	);
</script>

<div class="field">
	<label for={id}>{label}</label>
	<input
		{id}
		{name}
		{type}
		{value}
		{maxlength}
		{list}
		autocomplete="off"
		aria-invalid={error ? 'true' : undefined}
		aria-describedby={described || undefined}
	/>
	{#if hint}<p class="hint" id={`${id}-hint`}>{hint}</p>{/if}
	{#if error}<p class="field-error" id={`${id}-error`}>{errors[error]}</p>{/if}
</div>
