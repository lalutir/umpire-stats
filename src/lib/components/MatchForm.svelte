<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import CardCounter from '$lib/components/CardCounter.svelte';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import GradeSource from '$lib/components/GradeSource.svelte';
	import { DISCIPLINES, MATCH_SCOPES } from '$lib/enums';
	import { FEEDBACK_SOURCES, type FeedbackSource } from '$lib/feedback-items';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import {
		FIELD_NAMES,
		gradeText,
		parseMatchForm,
		tournamentKey,
		type FieldErrors,
		type FormValues
	} from '$lib/match-form';
	import type { Suggestions } from '$lib/server/matches/form-data';
	import { seasonLabelForDate } from '$lib/time';
	import { uuidv7 } from '$lib/uuid';

	interface Props {
		mode: 'new' | 'edit';
		/** Defaults, the stored match, or what came back from a refused post. */
		initial: FormValues;
		/** Error codes by field name, from the server. */
		serverErrors?: FieldErrors;
		suggestions: Suggestions;
		/** Grades of tournaments by `tournamentKey`. */
		tournamentGrades: Record<string, number>;
		storedSeason?: string;
		storedStatus?: string;
		storedGrades?: Partial<Record<FeedbackSource, number>>;
	}

	let {
		mode,
		initial,
		serverErrors = {},
		suggestions,
		tournamentGrades,
		storedSeason = '',
		storedStatus = '',
		storedGrades = {}
	}: Props = $props();

	// The form owns its values from here on: a new match or a refused post renders a new instance.
	let values: FormValues = $state(
		untrack(() => ({
			...Object.fromEntries(FIELD_NAMES.map((name) => [name, ''])),
			...initial
		}))
	);
	let clientErrors: FieldErrors | null = $state(null);
	let attempt = $state(0);
	let ready = $state(false);

	const codes = $derived(clientErrors ?? serverErrors);
	const national = $derived(values.scope !== 'international');
	const played = $derived(values.status === 'played');
	// A date is only optional for a stored match that has none.
	const dateRequired = untrack(() => mode === 'new' || !!initial.date);

	const season = $derived(
		/^\d{4}-\d{2}-\d{2}$/.test(values.date) ? seasonLabelForDate(values.date) : storedSeason
	);

	function fieldLabel(field: string): string {
		if (field.startsWith('grade.')) {
			const [, source, , item] = field.split('.');
			const name = nl.matches.sources[source as FeedbackSource];
			return item ? `${name}, ${(nl.matches.items as Record<string, string>)[item]}` : name;
		}
		const labels: Record<string, unknown> = nl.matches;
		const label = labels[field];
		return typeof label === 'string' ? label : '';
	}

	const errors: Record<string, string> = $derived(
		Object.fromEntries(
			Object.entries(codes).map(([field, code]) => [
				field,
				fill((nl.matches.errors as Record<string, string>)[code] ?? nl.matches.errors.invalid, {
					field: fieldLabel(field)
				})
			])
		)
	);
	// Hidden fields have nothing to link to.
	const problems = $derived(
		Object.entries(errors).map(([field, text]) => ({
			field: ['_form', 'id', 'revision', 'then'].includes(field) ? undefined : field,
			text
		}))
	);

	let open: Record<string, boolean> = $state({});
	$effect(() => {
		for (const source of FEEDBACK_SOURCES) {
			if (Object.keys(codes).some((field) => field.startsWith(`grade.${source}.`))) {
				open[source] = true;
			}
		}
	});

	// The tournament grade follows the tournament and season until the owner types one.
	let typedGrade = $state(
		untrack(() => (initial.tournamentGrade ?? '') !== (initial.tournamentGradeShown ?? ''))
	);
	$effect(() => {
		if (typedGrade || values.scope !== 'international') return;
		const grade = tournamentGrades[tournamentKey(season, values.tournament)];
		const text = grade === undefined ? '' : gradeText(grade);
		values.tournamentGrade = text;
		values.tournamentGradeShown = text;
	});

	onMount(() => {
		// Made here, on the device: posting the same form again is then the same match.
		if (mode === 'new' && !values.id) values.id = uuidv7();
		ready = true;
	});

	function check(event: SubmitEvent) {
		const data = new FormData(event.currentTarget as HTMLFormElement, event.submitter);
		const parsed = parseMatchForm(data, { dateRequired });
		if (parsed.ok) return;
		event.preventDefault();
		clientErrors = parsed.errors;
		attempt += 1;
	}
</script>

{#snippet text(name: string, label: string, list?: string, hint?: string)}
	<div class="field">
		<label for={name}>{label}</label>
		<input
			id={name}
			{name}
			type="text"
			autocomplete="off"
			autocapitalize="words"
			{list}
			bind:value={values[name]}
			aria-invalid={errors[name] ? 'true' : undefined}
			aria-describedby={[errors[name] && `${name}-error`, hint && `${name}-hint`]
				.filter(Boolean)
				.join(' ') || undefined}
		/>
		{#if hint}<p class="hint" id={`${name}-hint`}>{hint}</p>{/if}
		{#if errors[name]}<p class="field-error" id={`${name}-error`}>{errors[name]}</p>{/if}
	</div>
{/snippet}

{#snippet datalist(id: string, options: string[])}
	<datalist {id}>
		{#each options as option (option)}
			<option value={option}></option>
		{/each}
	</datalist>
{/snippet}

{#snippet choices(name: string, legend: string, options: [string, string][])}
	<fieldset
		role="radiogroup"
		aria-labelledby={`${name}-legend`}
		aria-invalid={errors[name] ? 'true' : undefined}
		aria-describedby={errors[name] ? `${name}-error` : undefined}
	>
		<legend id={`${name}-legend`}>{legend}</legend>
		<div class="segments">
			{#each options as [value, label], index (value)}
				<label class="choice">
					<input
						id={index === 0 ? name : `${name}-${value}`}
						type="radio"
						{name}
						{value}
						bind:group={values[name]}
					/>
					<span>{label}</span>
				</label>
			{/each}
		</div>
		{#if errors[name]}<p class="field-error" id={`${name}-error`}>{errors[name]}</p>{/if}
	</fieldset>
{/snippet}

{#snippet number(name: string, label: string, inputmode: 'numeric' | 'decimal')}
	<div class="field">
		<label for={name}>{label}</label>
		<input
			id={name}
			{name}
			type="text"
			{inputmode}
			autocomplete="off"
			bind:value={values[name]}
			aria-invalid={errors[name] ? 'true' : undefined}
			aria-describedby={errors[name] ? `${name}-error` : undefined}
		/>
		{#if errors[name]}<p class="field-error" id={`${name}-error`}>{errors[name]}</p>{/if}
	</div>
{/snippet}

{#key attempt}
	<ErrorSummary {problems} />
{/key}

<form method="POST" novalidate onsubmit={check}>
	<input type="hidden" name="id" value={values.id} />
	{#if mode === 'edit'}
		<input type="hidden" name="revision" value={values.revision} />
		<input type="hidden" name="scope" value={values.scope} />
		<p>
			{nl.matches.scope}:
			<strong>{nl.matches.scopes[national ? 'national' : 'international']}</strong>
		</p>
	{:else}
		{@render choices(
			'scope',
			nl.matches.scope,
			MATCH_SCOPES.map((scope) => [scope, nl.matches.scopes[scope]])
		)}
	{/if}

	<div class="field">
		<label for="date">{nl.matches.date}</label>
		<input
			id="date"
			name="date"
			type="date"
			min="2000-01-01"
			max="2100-12-31"
			bind:value={values.date}
			aria-invalid={errors.date ? 'true' : undefined}
			aria-describedby={errors.date ? 'date-error date-season' : 'date-season'}
		/>
		<p class="hint" id="date-season">{season ? fill(nl.matches.season, { season }) : ''}</p>
		{#if errors.date}<p class="field-error" id="date-error">{errors.date}</p>{/if}
	</div>

	{@render choices('status', nl.matches.status, [
		['played', nl.matches.statuses.played],
		['scheduled', nl.matches.statuses.scheduled],
		...(storedStatus === 'cancelled'
			? [['cancelled', nl.matches.statuses.cancelled] as [string, string]]
			: [])
	])}

	{@render choices('discipline', nl.matches.discipline, [
		...DISCIPLINES.map((value): [string, string] => [value, nl.matches.disciplines[value]]),
		['', nl.matches.disciplines.unknown]
	])}

	{#if national}
		{@render text('homeTeam', nl.matches.homeTeam, 'teams')}
		{@render text('awayTeam', nl.matches.awayTeam, 'teams')}
		{@render datalist('teams', suggestions.teams)}
	{:else}
		{@render text('homeCountry', nl.matches.homeCountry, 'countries')}
		{@render text('awayCountry', nl.matches.awayCountry, 'countries')}
		{@render datalist('countries', suggestions.countries)}
	{/if}

	{@render text('partner', nl.matches.partner, 'partners', nl.matches.partnerHint)}
	{@render datalist('partners', suggestions.partners)}

	{#if national}
		{@render text('competition', nl.matches.competition, 'competitions')}
		{@render datalist('competitions', suggestions.competitions)}
	{:else}
		{@render text('tournament', nl.matches.tournament, 'tournaments')}
		{@render datalist('tournaments', suggestions.tournaments)}
	{/if}
	{@render text('category', nl.matches.category, 'categories')}
	{@render datalist('categories', suggestions.categories)}
	{@render text('round', nl.matches.round)}

	{#if played}
		<fieldset>
			<legend>{nl.matches.cards}</legend>
			{#each ['cardsGreen', 'cardsYellow', 'cardsRed'] as const as name (name)}
				<CardCounter
					{name}
					label={nl.matches[name]}
					bind:value={values[name]}
					error={errors[name]}
				/>
			{/each}
			<button
				class="button secondary block"
				type="button"
				onclick={() => (values.cardsGreen = values.cardsYellow = values.cardsRed = '0')}
			>
				{nl.matches.noCards}
			</button>
		</fieldset>

		<fieldset>
			<legend>{nl.matches.score}</legend>
			<div class="pair">
				{@render number('homeScore', nl.matches.homeScore, 'numeric')}
				{@render number('awayScore', nl.matches.awayScore, 'numeric')}
			</div>
		</fieldset>
	{/if}

	<div class="field">
		<label for="notes">{nl.matches.notes}</label>
		<textarea
			id="notes"
			name="notes"
			rows="3"
			bind:value={values.notes}
			aria-invalid={errors.notes ? 'true' : undefined}
			aria-describedby={errors.notes ? 'notes-error' : undefined}></textarea>
		{#if errors.notes}<p class="field-error" id="notes-error">{errors.notes}</p>{/if}
	</div>

	{#if !national}
		<div oninput={() => (typedGrade = true)}>
			{@render number('tournamentGrade', nl.matches.tournamentGrade, 'decimal')}
		</div>
		<p class="hint">{nl.matches.tournamentGradeHint}</p>
		<input type="hidden" name="tournamentGradeShown" value={values.tournamentGradeShown} />
	{:else if played}
		<h2>{nl.matches.grades}</h2>
		{#each FEEDBACK_SOURCES as source (source)}
			<GradeSource
				{source}
				{values}
				{errors}
				stored={storedGrades[source]}
				bind:open={() => open[source] ?? false, (value) => (open[source] = value)}
			/>
		{/each}
	{:else}
		<p class="hint">{nl.matches.gradesLater}</p>
	{/if}

	<div class="actions">
		<button class="button block" type="submit" name="then" value="list" disabled={!ready}>
			{nl.matches.save}
		</button>
		<button class="button secondary block" type="submit" name="then" value="new" disabled={!ready}>
			{nl.matches.saveAndNew}
		</button>
	</div>
</form>

<style>
	.segments {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.segments .choice {
		flex: 1 1 6rem;
	}

	.pair {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.5rem;
	}

	.actions {
		display: grid;
		gap: 0.75rem;
		margin-top: var(--space);
	}
</style>
