<script lang="ts">
	import { resolve } from '$app/paths';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import TournamentFields from '$lib/components/TournamentFields.svelte';
	import { problemsOf } from '$lib/competition-form';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let { data, form } = $props();

	const text = nl.tournaments;
	// The fields of the day forms repeat per day: there the summary names the field, and only the
	// one form that adds a day is linked to.
	const dayFields: Record<string, string> = { date: text.dayDate, body: text.dayNote };
	const problems = $derived(
		problemsOf(form?.errors).map((problem) => {
			if (form?.form === 'save') return problem;
			const label = dayFields[problem.field ?? ''];
			return {
				field: form?.form === 'addDay' && problem.field === 'date' ? 'new-day' : undefined,
				text: label ? `${label}: ${problem.text}` : problem.text
			};
		})
	);
	const newDayError = $derived(
		form?.form === 'addDay' ? problemsOf(form.errors).find((p) => p.field === 'date') : undefined
	);
</script>

<svelte:head>
	<title>{data.name} - {nl.app.name}</title>
</svelte:head>

<main>
	<p><a class="back" href={resolve(toPublic('/tournaments') as '/')}>{text.back}</a></p>
	<h1>{data.name}</h1>
	<p class="hint">{data.subtitle}</p>

	{#if form}
		{#key form}<ErrorSummary {problems} />{/key}
	{:else if data.done}
		<p class="notice" role="status">{text.done[data.done]}</p>
	{/if}

	<h2>{text.matchesHeading}</h2>
	{#if data.groups.length === 0}
		<p>{text.noMatches}</p>
	{/if}
	{#each data.groups as group (group.id)}
		<h3>{group.label}</h3>
		<ul>
			{#each group.matches as item (item.id)}
				<li>
					<a href={resolve(toPublic(`/matches/${item.id}`) as '/')}>{item.title}</a>
					<span class="line">
						{[item.date, item.competition].filter(Boolean).join(' · ')}
					</span>
					{#if item.round}<span class="line">{fill(text.round, { round: item.round })}</span>{/if}
					{#if item.partner}
						<span class="line">{fill(text.partner, { partner: item.partner })}</span>
					{/if}
					{#if item.cards}<span class="line">{fill(text.cardsValue, item.cards)}</span>{/if}
				</li>
			{/each}
		</ul>
	{/each}

	<h2>{text.totals}</h2>
	<h3>{text.cards}</h3>
	{#if data.totals.cards.known === 0}
		<p>{text.cardsNone}</p>
	{:else}
		<p>{fill(text.cardsValue, data.totals.cards)}</p>
		<p class="hint">
			{fill(text.cardsKnown, {
				count: data.totals.cards.known,
				total: data.totals.cards.total
			})}
		</p>
	{/if}
	<h3>{text.partners}</h3>
	{#if data.totals.partners.length === 0}
		<p>{text.noPartners}</p>
	{:else}
		<ul>
			{#each data.totals.partners as partner (partner.name)}
				<li>{fill(text.partnerCount, partner)}</li>
			{/each}
		</ul>
	{/if}

	<h2>{text.grades}</h2>
	{#if data.tournamentGrade !== null}
		<p>{fill(text.tournamentGrade, { grade: data.tournamentGrade })}</p>
	{/if}
	{#each data.groups as group (group.id)}
		{#each group.matches.filter((item) => item.grades.length > 0) as item (item.id)}
			<h3>{item.title}</h3>
			<dl>
				{#each item.grades as grade (grade.label)}
					<dt>{grade.label}</dt>
					<dd>{grade.score}</dd>
				{/each}
			</dl>
		{/each}
	{/each}
	{#if data.tournamentGrade === null && data.groups.every( (group) => group.matches.every((item) => item.grades.length === 0) )}
		<p>{text.noGrades}</p>
	{/if}

	<h2>{text.feedback}</h2>
	{#if data.tournamentNote}
		<h3>{text.tournamentNote}</h3>
		<p class="note">{data.tournamentNote}</p>
	{/if}
	{#each data.groups as group (group.id)}
		{#each group.matches.filter((item) => item.feedback.length > 0) as item (item.id)}
			<h3>{item.title}</h3>
			{#each item.feedback as note, index (index)}
				<p class="hint">{note.label}</p>
				<p class="note">{note.body}</p>
			{/each}
		{/each}
	{/each}
	{#if !data.tournamentNote && data.groups.every( (group) => group.matches.every((item) => item.feedback.length === 0) )}
		<p>{text.noFeedback}</p>
	{/if}

	<h2>{text.days}</h2>
	{#if data.days.length === 0}
		<p>{text.noDays}</p>
	{/if}
	{#each data.days as day (day.id)}
		<section>
			<h3>{day.label}</h3>
			<form method="POST" action={toPublic('?/saveNote')}>
				<input type="hidden" name="day" value={day.id} />
				<div class="field">
					<label for={`note-${day.id}`}>
						{text.dayNote} <span class="visually-hidden">({day.label})</span>
					</label>
					<textarea id={`note-${day.id}`} name="body" rows="4" value={day.note}></textarea>
				</div>
				<button class="button secondary" type="submit">{text.saveNote}</button>
			</form>
			<details>
				<summary>
					{text.editDay} <span class="visually-hidden">({day.label})</span>
				</summary>
				<form class="day-date" method="POST" action={toPublic('?/saveDay')}>
					<input type="hidden" name="day" value={day.id} />
					<div class="field">
						<label for={`date-${day.id}`}>{text.dayDate}</label>
						<input id={`date-${day.id}`} name="date" type="date" value={day.date} />
					</div>
					<button class="button secondary" type="submit">{text.saveDay}</button>
				</form>
				<form method="POST" action={toPublic('?/deleteDay')}>
					<input type="hidden" name="day" value={day.id} />
					<button class="button secondary" type="submit">{text.deleteDay}</button>
				</form>
			</details>
		</section>
	{/each}
	<form class="new-day" method="POST" action={toPublic('?/addDay')}>
		<div class="field">
			<label for="new-day">{text.newDayDate}</label>
			<input
				id="new-day"
				name="date"
				type="date"
				aria-invalid={newDayError ? 'true' : undefined}
				aria-describedby={newDayError ? 'new-day-error' : undefined}
			/>
			{#if newDayError}<p class="field-error" id="new-day-error">{newDayError.text}</p>{/if}
		</div>
		<button class="button secondary" type="submit">{text.addDay}</button>
	</form>

	<h2>{text.editHeading}</h2>
	<form method="POST" action={toPublic('?/save')}>
		<TournamentFields
			values={form?.form === 'save' ? form.values : data.values}
			errors={form?.form === 'save' ? form.errors : {}}
			choices={data.choices}
		/>
		<button class="button block" type="submit">{text.save}</button>
	</form>

	<details>
		<summary>{text.delete}</summary>
		<p>{text.deleteHint}</p>
		<form method="POST" action={toPublic('?/delete')}>
			<button class="button secondary" type="submit">{text.delete}</button>
		</form>
	</details>
</main>

<style>
	.back,
	li a {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
	}

	h1,
	h3,
	li,
	.note {
		overflow-wrap: anywhere;
	}

	h2 {
		margin: calc(var(--space) * 1.5) 0 0.5rem;
		font-size: 1.25rem;
	}

	h3 {
		margin: var(--space) 0 0.25rem;
		font-size: 1rem;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		padding: 0.5rem 0;
		border-bottom: 1px solid var(--color-text-muted);
	}

	.line {
		display: block;
		color: var(--color-text-muted);
	}

	dl {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
		gap: 0.25rem var(--space);
		margin: 0;
	}

	dd {
		margin: 0;
	}

	.note {
		margin: 0 0 0.5rem;
		white-space: pre-wrap;
	}

	h1 + .hint {
		margin-bottom: var(--space);
	}

	.day-date {
		margin-bottom: var(--space);
	}

	.new-day {
		margin-top: calc(var(--space) * 1.5);
	}

	summary {
		min-height: var(--tap-target);
		padding: 0.5rem 0;
		color: var(--color-primary);
		font-weight: 600;
		cursor: pointer;
	}
</style>
