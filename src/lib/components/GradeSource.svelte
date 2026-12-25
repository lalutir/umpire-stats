<script lang="ts">
	import { FEEDBACK_ITEMS, ITEM_SCORES, itemGrade, type FeedbackSource } from '$lib/feedback-items';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import { itemField, noteField, parseGrade, scoreField, type FormValues } from '$lib/match-form';
	import NoteField from './NoteField.svelte';

	interface Props {
		source: FeedbackSource;
		/** The form's values by field name; the inputs write into it. */
		values: FormValues;
		/** Dutch error texts by field name. */
		errors: Record<string, string>;
		/** The grade already stored for this source. */
		stored?: number;
		/** Author and date of the stored note. */
		noteMeta?: string;
		open?: boolean;
	}

	let { source, values, errors, stored, noteMeta, open = $bindable(false) }: Props = $props();

	const format = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 1 });
	const codes = $derived(FEEDBACK_ITEMS[source]);
	const score = $derived(scoreField(source));
	const note = $derived(noteField(source));
	const answered = $derived(
		codes
			.map((item) => values[itemField(source, item)])
			.filter((value) => !!value)
			.map(Number)
	);
	const computed = $derived(itemGrade(answered, codes.length));
	const status = $derived(
		computed !== null
			? fill(nl.matches.computed, { grade: format.format(computed) })
			: answered.length > 0
				? fill(nl.matches.answered, { count: answered.length, total: codes.length })
				: ''
	);

	const gradeLine = (grade: number) => fill(nl.matches.computed, { grade: format.format(grade) });
	// The closed section says what it holds: what is being typed, or else the stored grade.
	const summary = $derived.by(() => {
		if (status) return status;
		const typed = values[score]?.trim();
		if (typed) {
			const grade = parseGrade(typed);
			return grade === null ? typed : gradeLine(grade);
		}
		return stored === undefined ? '' : gradeLine(stored);
	});

	function clear() {
		values[score] = '';
		for (const item of codes) values[itemField(source, item)] = '';
	}
</script>

<details bind:open>
	<summary>
		<span>{nl.matches.sources[source]}</span>
		<span class="summary-grade">{summary}</span>
		{#if values[note]?.trim()}<span class="summary-grade">{nl.matches.hasNote}</span>{/if}
	</summary>

	{#if stored !== undefined}
		<p class="hint">{fill(nl.matches.storedGrade, { grade: format.format(stored) })}</p>
	{/if}

	<div class="field">
		<label for={score}>
			{nl.matches.gradeDirect}<span class="visually-hidden"> {nl.matches.sources[source]}</span>
		</label>
		<input
			id={score}
			name={score}
			type="text"
			inputmode="decimal"
			autocomplete="off"
			bind:value={values[score]}
			aria-invalid={errors[score] ? 'true' : undefined}
			aria-describedby={errors[score] ? `${score}-error` : undefined}
		/>
		{#if errors[score]}<p class="field-error" id={`${score}-error`}>{errors[score]}</p>{/if}
	</div>

	<p class="hint">{nl.matches.gradeItems}</p>
	{#each codes as item (item)}
		{@const field = itemField(source, item)}
		<fieldset
			role="radiogroup"
			aria-labelledby={`${field}-legend`}
			aria-invalid={errors[field] ? 'true' : undefined}
			aria-describedby={errors[field] ? `${field}-error` : undefined}
		>
			<legend id={`${field}-legend`}>
				{nl.matches.items[item]}<span class="visually-hidden"> ({nl.matches.sources[source]})</span>
			</legend>
			{#if errors[field]}<p class="field-error" id={`${field}-error`}>{errors[field]}</p>{/if}
			{#each ITEM_SCORES as value, index (value)}
				<label class="choice">
					<input
						id={index === 0 ? field : `${field}-${value}`}
						type="radio"
						name={field}
						value={String(value)}
						bind:group={values[field]}
					/>
					<span><strong>{value}</strong> {nl.matches.options[`score${value}`]}</span>
				</label>
			{/each}
		</fieldset>
	{/each}

	<output aria-live="polite">{status}</output>
	<button class="button secondary block" type="button" onclick={clear}>
		{fill(nl.matches.clearGrade, { source: nl.matches.sources[source] })}
	</button>

	<NoteField
		name={note}
		label={nl.matches.feedbackNote}
		context={nl.matches.sources[source]}
		bind:value={values[note]}
		error={errors[note]}
		meta={noteMeta}
	/>
</details>

<style>
	details {
		margin-bottom: 0.5rem;
		padding: 0 0.75rem;
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
		background: var(--color-surface);
	}

	details[open] {
		padding-bottom: 0.75rem;
	}

	summary {
		min-height: var(--tap-target);
		padding: 0.625rem 0;
		font-weight: 600;
		cursor: pointer;
	}

	.summary-grade {
		margin-left: 0.5rem;
		color: var(--color-text-muted);
		font-weight: 400;
	}

	output {
		display: block;
		margin-bottom: 0.5rem;
		font-weight: 600;
		font-size: 1.1rem;
	}
</style>
