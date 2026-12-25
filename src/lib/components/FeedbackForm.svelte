<script lang="ts">
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import { FEEDBACK_FROM, FEEDBACK_TYPES } from '$lib/enums';
	import { MAX_FEEDBACK_TEXT, MAX_FROM_NAME } from '$lib/feedback-form';
	import { FEEDBACK_ITEMS } from '$lib/feedback-items';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	// The form of a new or existing entry. A plain post: it works without JavaScript.
	let {
		action,
		values,
		matches,
		errors = {},
		hidden
	}: {
		action: string;
		values: Record<string, string>;
		matches: { value: string; label: string }[];
		/** Error code per field; '_form' for the form as a whole. */
		errors?: Record<string, string>;
		hidden: Record<string, string>;
	} = $props();

	const text = nl.feedback;
	const labels: Record<string, string> = {
		date: text.date,
		from: text.fromKind,
		fromName: text.fromName,
		type: text.type,
		item: text.item,
		match: text.match,
		text: text.text
	};
	const messages: Record<string, string> = text.errors;
	const message = (field: string) =>
		messages[errors[field]].replace('{field}', labels[field] ?? '');
	const problems = $derived(
		Object.keys(errors).map((field) => ({
			field: field === '_form' ? undefined : field,
			text: message(field)
		}))
	);
	const invalid = (field: string) => (errors[field] ? 'true' : undefined);
	const described = (field: string) => (errors[field] ? `${field}-error` : undefined);

	const selects = $derived([
		{
			name: 'from',
			empty: text.choose,
			choices: FEEDBACK_FROM.map((value) => ({ value, label: text.froms[value] }))
		},
		{
			name: 'type',
			empty: text.choose,
			choices: FEEDBACK_TYPES.map((value) => ({ value, label: text.types[value] }))
		},
		{
			name: 'item',
			empty: text.noItem,
			choices: FEEDBACK_ITEMS.coach.map((value) => ({ value, label: nl.matches.items[value] }))
		},
		{ name: 'match', empty: text.noMatch, choices: matches }
	]);
</script>

<ErrorSummary {problems} />

<form method="POST" action={toPublic(action)} novalidate>
	{#each Object.entries(hidden) as [name, value] (name)}
		<input type="hidden" {name} {value} />
	{/each}
	<div class="field">
		<label for="date">{text.date}</label>
		<input
			type="date"
			id="date"
			name="date"
			value={values.date ?? ''}
			required
			aria-invalid={invalid('date')}
			aria-describedby={described('date')}
		/>
		{#if errors.date}<p class="field-error" id="date-error">{message('date')}</p>{/if}
	</div>
	{#each selects as select (select.name)}
		<div class="field">
			<label for={select.name}>{labels[select.name]}</label>
			<select
				id={select.name}
				name={select.name}
				aria-invalid={invalid(select.name)}
				aria-describedby={described(select.name)}
			>
				<option value="">{select.empty}</option>
				{#each select.choices as choice (choice.value)}
					<option value={choice.value} selected={choice.value === values[select.name]}>
						{choice.label}
					</option>
				{/each}
			</select>
			{#if errors[select.name]}
				<p class="field-error" id={`${select.name}-error`}>{message(select.name)}</p>
			{/if}
		</div>
		{#if select.name === 'from'}
			<div class="field">
				<label for="fromName">{text.fromName}</label>
				<input
					id="fromName"
					name="fromName"
					value={values.fromName ?? ''}
					maxlength={MAX_FROM_NAME}
					autocomplete="off"
					aria-invalid={invalid('fromName')}
					aria-describedby={described('fromName')}
				/>
				{#if errors.fromName}
					<p class="field-error" id="fromName-error">{message('fromName')}</p>
				{/if}
			</div>
		{/if}
	{/each}
	<div class="field">
		<label for="text">{text.text}</label>
		<textarea
			id="text"
			name="text"
			rows="6"
			maxlength={MAX_FEEDBACK_TEXT}
			required
			value={values.text ?? ''}
			aria-invalid={invalid('text')}
			aria-describedby={described('text')}></textarea>
		{#if errors.text}<p class="field-error" id="text-error">{message('text')}</p>{/if}
	</div>
	<button class="button block" type="submit">{text.save}</button>
</form>
