<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import CardCounter from '$lib/components/CardCounter.svelte';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import GradeSource from '$lib/components/GradeSource.svelte';
	import NoteField from '$lib/components/NoteField.svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { DISCIPLINES, MATCH_SCOPES } from '$lib/enums';
	import { FEEDBACK_SOURCES, type FeedbackSource } from '$lib/feedback-items';
	import { formatDate } from '$lib/format';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import { errorText } from '$lib/match-errors';
	import {
		announceOutbox,
		hasOfflinePages,
		OUTBOX_EVENT,
		keepStorage,
		outboxStore,
		syncNow
	} from '$lib/offline/client';
	import { saveToOutbox, type OutboxRecord } from '$lib/offline/outbox';
	import {
		FIELD_NAMES,
		gradeText,
		noteField,
		parseMatchForm,
		tournamentKey,
		type FieldErrors,
		type FormValues
	} from '$lib/match-form';
	import type { SyncResult } from '$lib/offline/sync';
	import type { Suggestions } from '$lib/server/matches/form-data';
	import { amsterdamDate, seasonLabelForDate } from '$lib/time';
	import { uuidv7 } from '$lib/uuid';
	import { internalQuery, toPublic } from '$lib/urls';

	interface Props {
		mode: 'new' | 'edit';
		/** The logged-in account, kept with what is saved on the device. */
		userId: string;
		/** Defaults, the stored match, or what came back from a refused post. */
		initial: FormValues;
		/** Error codes by field name, from the server. */
		serverErrors?: FieldErrors;
		suggestions: Suggestions;
		/** Grades of tournaments by `tournamentKey`. */
		tournamentGrades: Record<string, number>;
		/** Notes of tournaments by `tournamentKey`. */
		tournamentNotes: Record<string, string>;
		/** The stored match as form values: a long stored note may be saved as it is. */
		storedValues?: FormValues;
		/** The sources with a stored note, with its author and date. */
		storedNotes?: Partial<Record<FeedbackSource, string>>;
		storedSeason?: string;
		storedStatus?: string;
		storedGrades?: Partial<Record<FeedbackSource, number>>;
	}

	let {
		mode,
		userId,
		initial,
		serverErrors = {},
		suggestions,
		tournamentGrades,
		tournamentNotes,
		storedValues,
		storedNotes = {},
		storedSeason = '',
		storedStatus = '',
		storedGrades = {}
	}: Props = $props();

	const blank: FormValues = Object.fromEntries(FIELD_NAMES.map((name) => [name, '']));

	// The form owns its values from here on: a new match or a refused post renders a new instance.
	let values: FormValues = $state(untrack(() => ({ ...blank, ...initial })));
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

	const errors: Record<string, string> = $derived(
		Object.fromEntries(
			Object.entries(codes).map(([field, code]) => [field, errorText(field, code)])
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

	// The tournament note does the same.
	let typedNote = $state(
		untrack(() => (initial.tournamentNote ?? '') !== (initial.tournamentNoteShown ?? ''))
	);
	$effect(() => {
		if (typedNote || values.scope !== 'international') return;
		const note = tournamentNotes[tournamentKey(season, values.tournament)] ?? '';
		values.tournamentNote = note;
		values.tournamentNoteShown = note;
	});
	// The tournaments of the season of the date. Another season's choice is not shown or posted, but
	// is kept: a date that is still being typed passes through other seasons.
	const events = $derived(suggestions.events.filter((event) => event.season === season));
	const link = $derived(
		events.some((event) => event.id === values.tournamentLink) ? values.tournamentLink : ''
	);

	// An international match has no grades per source, but a stored note stays correctable.
	const oldNotes = $derived(FEEDBACK_SOURCES.filter((source) => storedNotes[source] !== undefined));

	// Set while what is shown also waits on this device: said above the form.
	let queued = $state(false);
	let loginNeeded = $state(false);
	let busy = $state(false);
	let pressed = $state('list');
	let notice: HTMLParagraphElement | undefined = $state();
	// Logging in brings the owner back here.
	const here = $derived(encodeURIComponent(page.url.pathname + page.url.search));
	// The values as opened or last saved: what differs from them is what the owner changed.
	let shown: FormValues = {};
	// The match the notice above the form is about.
	let waitingId = '';

	const refusal = (record: OutboxRecord) => record.errors ?? { _form: record.code ?? 'refused' };

	/** Lays what still waits on this device for this match over the form. */
	async function restoreQueued() {
		const id =
			mode === 'edit'
				? values.id
				: internalQuery(new URLSearchParams(location.search)).get('outbox');
		if (!id) return;
		const record = await outboxStore().get(id);
		if (!record || record.userId !== userId || record.discardedAt) return;
		const names = record.mode === 'new' ? Object.keys(record.fields) : record.touched;
		for (const name of names) values[name] = record.fields[name] ?? '';
		if (record.mode === 'new') values.id = record.id;
		if (record.touched.includes('tournamentGrade')) typedGrade = true;
		if (record.touched.includes('tournamentNote')) typedNote = true;
		if (record.state === 'error') clientErrors = refusal(record);
		queued = record.state === 'pending';
		waitingId = record.id;
	}

	// Delivered while the form is open: it is no longer waiting.
	function delivered(event: Event) {
		const result = (event as CustomEvent<Partial<SyncResult>>).detail;
		if (result.synced?.includes(waitingId)) queued = loginNeeded = false;
	}

	onMount(() => {
		window.addEventListener(OUTBOX_EVENT, delivered);
		void prepare();
		return () => window.removeEventListener(OUTBOX_EVENT, delivered);
	});

	async function prepare() {
		// A stored copy of the page may be days old: a new match is for today.
		if (mode === 'new' && Object.keys(serverErrors).length === 0) {
			values.date = amsterdamDate(new Date());
		}
		try {
			await restoreQueued();
		} catch (error) {
			console.error('Reading the outbox failed', error);
		}
		// Made here, on the device: posting the same form again is then the same match.
		if (mode === 'new' && !values.id) values.id = uuidv7();
		shown = { ...values };
		ready = true;
	}

	function label(fields: FormValues): string {
		const teams =
			fields.scope === 'international'
				? [fields.homeCountry, fields.awayCountry]
				: [fields.homeTeam, fields.awayTeam];
		const names = teams.filter(Boolean).join(' - ') || nl.matches.unknownTeams;
		return fields.date ? `${names} (${formatDate(fields.date)})` : names;
	}

	/** Without the outbox (no IndexedDB): post the form as a plain form does. */
	function postNatively(form: HTMLFormElement, then: string) {
		const hidden = document.createElement('input');
		hidden.type = 'hidden';
		hidden.name = 'then';
		hidden.value = then;
		form.append(hidden);
		form.submit();
	}

	function refused(record: OutboxRecord) {
		clientErrors = refusal(record);
		attempt += 1;
	}

	/**
	 * "Save and add another" without leaving the page: a blank entry with its own id, so it cannot
	 * overwrite the match just saved. Scope and discipline stay, as the next page would have them.
	 */
	function startOver() {
		const { scope, discipline } = values;
		values = {
			...blank,
			id: uuidv7(),
			scope,
			discipline,
			date: amsterdamDate(new Date()),
			status: 'played',
			cardsGreen: '0',
			cardsYellow: '0',
			cardsRed: '0'
		};
		typedGrade = false;
		typedNote = false;
		open = {};
		shown = { ...values };
	}

	/** Saves on the device first, then sends; the page moves on in both cases. */
	async function save(event: SubmitEvent) {
		event.preventDefault();
		const form = event.currentTarget as HTMLFormElement;
		const data = new FormData(form, event.submitter);
		const parsed = parseMatchForm(data, { dateRequired, stored: storedValues });
		if (!parsed.ok) {
			clientErrors = parsed.errors;
			attempt += 1;
			return;
		}
		if (busy) return;
		busy = true;
		clientErrors = {};
		queued = loginNeeded = false;
		const then = parsed.data.then;
		pressed = then;
		const { id } = parsed.values;
		waitingId = id;
		try {
			await saveToOutbox(outboxStore(), {
				userId,
				mode,
				fields: parsed.values,
				shown,
				label: label(parsed.values),
				now: new Date().toISOString()
			});
		} catch (error) {
			console.error('Saving on the device failed', error);
			postNatively(form, then);
			return;
		}
		// What was sent, not a choice that is hidden for this season.
		shown = { ...values, tournamentLink: link };
		keepStorage();
		announceOutbox();
		try {
			const result = await syncNow(userId, true);
			const record = await outboxStore().get(id);
			const target = then === 'new' ? '/matches/new' : '/matches';
			const go = (query: string) => location.assign(resolve(toPublic(`${target}?${query}`) as '/'));
			if (!record) {
				go(`saved=${id}`);
				return;
			}
			if (record.state === 'error') refused(record);
			else if (result.loginNeeded) queued = loginNeeded = true;
			// Without stored pages there is nowhere to go: stay, with what was typed.
			else if (hasOfflinePages()) go(`queued=${id}`);
			else queued = true;
		} catch (error) {
			console.error('Synchronising failed', error);
			queued = true;
		}
		if (queued && then === 'new' && mode === 'new') startOver();
		busy = false;
		// The save button is far below the notice: bring it into view and have it read out.
		if (queued) {
			await tick();
			notice?.focus();
		}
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

{#if queued}
	<p class="notice" role="status" tabindex="-1" bind:this={notice}>
		{nl.offline.savedHere}
		{#if loginNeeded}
			{nl.offline.loginToSync}
			<a href={resolve(toPublic(`/login?redirectTo=${here}`) as '/')}>{nl.offline.login}</a>
		{/if}
	</p>
{/if}

<form method="POST" novalidate onsubmit={save}>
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

	{#if suggestions.events.length > 0}
		<div class="field">
			<label for="tournamentLink">{nl.matches.tournamentLink}</label>
			<select
				id="tournamentLink"
				name="tournamentLink"
				bind:value={() => link, (value) => (values.tournamentLink = value)}
				aria-invalid={errors.tournamentLink ? 'true' : undefined}
				aria-describedby={errors.tournamentLink
					? 'tournamentLink-error tournamentLink-hint'
					: 'tournamentLink-hint'}
			>
				<option value="">{nl.matches.noTournament}</option>
				{#each events as event (event.id)}
					<option value={event.id}>{event.name}</option>
				{/each}
			</select>
			<p class="hint" id="tournamentLink-hint">{nl.matches.tournamentLinkHint}</p>
			{#if errors.tournamentLink}
				<p class="field-error" id="tournamentLink-error">{errors.tournamentLink}</p>
			{/if}
		</div>
	{/if}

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
		<NoteField
			name="tournamentNote"
			label={nl.matches.tournamentNote}
			bind:value={values.tournamentNote}
			error={errors.tournamentNote}
			oninput={() => (typedNote = true)}
		/>
		<input type="hidden" name="tournamentNoteShown" value={values.tournamentNoteShown} />
		{#if oldNotes.length > 0}
			<h2>{nl.matches.feedbackNotes}</h2>
			{#each oldNotes as source (source)}
				<NoteField
					name={noteField(source)}
					label={fill(nl.matches.noteOf, { source: nl.matches.sources[source] })}
					bind:value={values[noteField(source)]}
					error={errors[noteField(source)]}
					meta={storedNotes[source]}
				/>
			{/each}
		{/if}
	{:else if played}
		<h2>{nl.matches.grades}</h2>
		{#each FEEDBACK_SOURCES as source (source)}
			<GradeSource
				{source}
				{values}
				{errors}
				stored={storedGrades[source]}
				noteMeta={storedNotes[source]}
				bind:open={() => open[source] ?? false, (value) => (open[source] = value)}
			/>
		{/each}
	{:else}
		<p class="hint">{nl.matches.gradesLater}</p>
	{/if}

	<div class="actions">
		<button class="button block" type="submit" name="then" value="list" disabled={!ready || busy}>
			{busy && pressed !== 'new' ? nl.offline.saving : nl.matches.save}
		</button>
		<button
			class="button secondary block"
			type="submit"
			name="then"
			value="new"
			disabled={!ready || busy}
		>
			{busy && pressed === 'new' ? nl.offline.saving : nl.matches.saveAndNew}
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
