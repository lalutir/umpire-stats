<script lang="ts">
	import { resolve } from '$app/paths';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let { data, form } = $props();

	const text = nl.importReport;
	const previewing = $derived(data.previewing);

	const introText = $derived(
		data.run.status === 'previewed'
			? text.run.previewIntro
			: data.run.status === 'applied'
				? text.run.appliedIntro
				: data.run.status === 'discarded'
					? text.run.discardedIntro
					: text.run.undoneIntro
	);

	const whenText = $derived(
		data.run.startedText.replaceAll('-', '\u2011').replaceAll(' ', '\u00a0')
	);

	const own = $derived(data.rows.filter((row) => row.imported));
	const others = $derived(data.rows.filter((row) => !row.imported));
	const nothingNew = $derived(data.run.status === 'applied' && data.totals?.updated === 0);

	type Row = (typeof data.rows)[number];
	type Match = Row['choices'][number];

	const teamsText = (match: Match) =>
		[match.homeCountry, match.awayCountry].filter(Boolean).join(' – ');

	const matchTitle = (match: Match) =>
		[
			teamsText(match),
			match.category,
			[match.competition, match.season].filter(Boolean).join(' '),
			match.date ?? text.rows.noDate
		]
			.filter(Boolean)
			.join(' · ');

	function rowTitle(row: Row): string {
		const { date, time, home, away, matchText, competition } = row.assignment;
		const teams = home && away ? `${home} – ${away}` : matchText || competition;
		return `${date} ${time} · ${teams}`;
	}

	const factsText = (row: Row) =>
		fill(text.rows.facts, {
			competition: row.assignment.competition,
			match: row.assignment.matchText,
			role: row.assignment.role
		});

	function fillsText(row: Row): string | null {
		const { date, time, score } = row.fills;
		const fields = [
			date && fill(text.rows.date, { value: date }),
			time && fill(text.rows.time, { value: time }),
			score && fill(text.rows.score, { value: score })
		].filter(Boolean);
		if (fields.length === 0) return null;
		return fill(previewing ? text.rows.fills : text.rows.filled, { fields: fields.join(', ') });
	}

	const reasonText = (row: Row) =>
		row.reason ? fill(text.reasons[row.reason], { date: row.match?.date ?? '' }) : null;

	const noteStatus = (note: (typeof data.notes)[number]) =>
		(previewing ? text.notes.preview : text.notes.done)[note.status];
</script>

<svelte:head>
	<title>{text.title} - {nl.app.name}</title>
</svelte:head>

{#snippet totalsBlock()}
	{#if data.totals}
		{@const totals = data.totals}
		<section aria-labelledby="totals-heading">
			<h2 id="totals-heading">{text.totals.heading}</h2>
			<dl class="totals">
				{#each ['dated', 'updated', 'notes', 'reserve', 'unlinked'] as const as key (key)}
					<div>
						<dt>{text.totals[key]}</dt>
						<dd>{totals[key]}</dd>
					</div>
				{/each}
			</dl>
		</section>
	{/if}
{/snippet}

{#snippet reportBlock()}
	{#if data.report}
		{@const report = data.report}
		<section aria-labelledby="report-heading">
			<h2 id="report-heading">{text.report.heading}</h2>
			<dl class="facts">
				<div>
					<dt>{text.report.event}</dt>
					<dd>{report.event}</dd>
				</div>
				{#if report.location}
					<div>
						<dt>{text.report.location}</dt>
						<dd>{report.location}</dd>
					</div>
				{/if}
				{#if report.dates}
					<div>
						<dt>{text.report.dates}</dt>
						<dd>{report.dates}</dd>
					</div>
				{/if}
				{#if report.enteredBy}
					<div>
						<dt>{text.report.enteredBy}</dt>
						<dd>{report.enteredBy}</dd>
					</div>
				{/if}
			</dl>
			<h3>{text.report.feedback}</h3>
			<p class="body">{report.notes || text.report.noFeedback}</p>
		</section>

		<section aria-labelledby="grade-heading">
			<h2 id="grade-heading">{text.grade.heading}</h2>
			{#if report.mark}<p>{fill(text.grade.mark, { mark: report.mark })}</p>{/if}
			{#each data.grades as grade (`${grade.competition} ${grade.season}`)}
				<p>
					{grade.score === null
						? fill(text.grade.none, { competition: grade.competition, season: grade.season })
						: fill(text.grade.stored, { ...grade, score: grade.score })}
				</p>
			{/each}
		</section>
	{/if}
{/snippet}

{#snippet rowsBlock()}
	<section aria-labelledby="rows-heading">
		<h2 id="rows-heading">{text.rows.heading}</h2>
		{#if own.length === 0}
			<p>{text.rows.none}</p>
		{/if}
		<ul class="plain">
			{#each own as row (row.rowId)}
				<li class="card">
					<h3>{rowTitle(row)}</h3>
					<p>{factsText(row)}</p>
					{#if row.assignment.result}
						<p>{fill(text.rows.result, { result: row.assignment.result })}</p>
					{/if}
					{#if previewing && row.choices.length > 0}
						<div class="field">
							<label for={`link-${row.ref}`}>
								{text.rows.match}
								<span class="visually-hidden">({rowTitle(row)})</span>
							</label>
							<select id={`link-${row.ref}`} name={`link.${row.ref}`}>
								<option value="none" selected={row.matchId === null}>{text.rows.skip}</option>
								{#each row.choices as choice (choice.matchId)}
									<option value={choice.matchId} selected={row.matchId === choice.matchId}>
										{matchTitle(choice)}
									</option>
								{/each}
							</select>
						</div>
					{/if}
					{#if row.match}<p class="name">{matchTitle(row.match)}</p>{/if}
					{#if fillsText(row)}<p><strong>{fillsText(row)}</strong></p>{/if}
					{#if previewing && row.choices.length === 0}
						<p class="reason">{text.rows.noChoices}</p>
					{:else if reasonText(row)}
						<p class="reason">{reasonText(row)}</p>
					{/if}
					<!-- A preview is rolled back: the link shows the match as it is stored now. -->
					{#if row.matchId}
						<p>
							<a href={resolve(toPublic(`/matches/${row.matchId}`) as '/')}>
								{text.rows.open}
								<span class="visually-hidden">({rowTitle(row)})</span>
							</a>
						</p>
					{/if}
				</li>
			{/each}
		</ul>
		{#if others.length > 0}
			<details>
				<summary>{fill(text.rows.others, { count: others.length })}</summary>
				<ul class="plain">
					{#each others as row (row.rowId)}
						<li class="row">
							<p class="name">{rowTitle(row)}</p>
							<p>{factsText(row)}</p>
						</li>
					{/each}
				</ul>
			</details>
		{/if}
	</section>
{/snippet}

{#snippet notesBlock()}
	{#if data.notes.length > 0}
		<section aria-labelledby="notes-heading">
			<h2 id="notes-heading">{text.notes.heading}</h2>
			<p>{text.notes.intro}</p>
			<ul class="plain">
				{#each data.notes as note (note.match.matchId)}
					<li class="row">
						<p class="name">{matchTitle(note.match)}</p>
						<p>{noteStatus(note)}</p>
						{#if previewing && (note.status === 'kept' || note.status === 'replaced')}
							{#if note.existing}
								<p class="reason">{text.notes.existing}</p>
								<p class="body">{note.existing}</p>
							{:else}
								<p class="reason">{text.notes.cleared}</p>
							{/if}
							<label class="choice">
								<input
									type="checkbox"
									name={`note.${note.ref}`}
									value="replace"
									checked={note.status === 'replaced'}
								/>
								<span>
									{text.notes.replace}
									<span class="visually-hidden">({matchTitle(note.match)})</span>
								</span>
							</label>
						{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/if}
{/snippet}

<main>
	<p><a href={resolve(toPublic('/import/report') as '/')}>{text.run.back}</a></p>
	<h1>{fill(nl.import.run.heading, { when: whenText })}</h1>
	{#if data.run.filename}<p class="name">{data.run.filename}</p>{/if}
	<p class="status" role="status">
		<strong>{nl.import.status[data.run.status as keyof typeof nl.import.status]}</strong>
		<span> {introText}</span>
	</p>

	{#if form?.message}
		<ErrorSummary problems={[{ text: form.message }]} />
	{:else if form && 'blocked' in form && form.blocked}
		<ErrorSummary
			problems={[
				{
					text:
						form.blocked === 1
							? nl.import.run.undoBlockedOne
							: fill(nl.import.run.undoBlockedMany, { count: form.blocked })
				}
			]}
		/>
	{:else if form && 'undone' in form && form.undone}
		<p class="status" role="status">{text.run.undone}</p>
	{/if}
	{#if data.staleChoice}
		<p class="status" role="status">{nl.import.run.staleChoice}</p>
	{/if}
	{#if nothingNew}
		<p class="status" role="status">{text.run.nothingNew}</p>
	{/if}

	{#if previewing}
		<form method="POST" action={toPublic('?/confirm')}>
			{@render totalsBlock()}
			{@render reportBlock()}
			<p>{text.run.changeHint}</p>
			{@render rowsBlock()}
			{@render notesBlock()}
			<div class="actions">
				<button class="button block" type="submit">{nl.import.run.confirm}</button>
				<button class="button secondary block" type="submit" formaction={toPublic('?/refresh')}>
					{nl.import.run.refresh}
				</button>
			</div>
		</form>
		<form method="POST" action={toPublic('?/discard')}>
			<button class="button secondary block" type="submit">{nl.import.run.discard}</button>
		</form>
	{:else}
		{@render totalsBlock()}
		{@render reportBlock()}
		{#if data.report}
			{@render rowsBlock()}
			{@render notesBlock()}
		{/if}

		{#if data.run.status === 'applied'}
			<section aria-labelledby="undo-heading">
				<h2 id="undo-heading">{nl.import.run.undo}</h2>
				<p>{text.run.undoIntro}</p>
				<form method="POST" action={toPublic('?/undo')}>
					<button class="button secondary block" type="submit">{nl.import.run.undo}</button>
				</form>
			</section>
		{/if}
	{/if}
</main>

<style>
	h2 {
		margin: calc(var(--space) * 2) 0 0.5rem;
		font-size: 1.25rem;
	}

	h3 {
		margin: var(--space) 0 0.25rem;
		font-size: 1rem;
	}

	.name {
		overflow-wrap: anywhere;
		font-weight: 600;
	}

	.body {
		overflow-wrap: anywhere;
		white-space: pre-line;
	}

	.status {
		padding: 0.5rem var(--space);
		border: 2px solid var(--color-primary);
		border-radius: 0.5rem;
		background: var(--color-surface);
	}

	.status strong {
		display: block;
	}

	.plain {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.card {
		margin-bottom: var(--space);
		padding: var(--space);
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
		background: var(--color-surface);
		overflow-wrap: anywhere;
	}

	.card h3 {
		margin-top: 0;
	}

	.card p {
		margin: 0 0 0.25rem;
	}

	.card select {
		width: 100%;
		min-height: var(--tap-target);
	}

	.row {
		padding: 0.5rem 0;
		border-bottom: 1px solid var(--color-text-muted);
	}

	.row p {
		margin: 0 0 0.25rem;
	}

	.reason {
		color: var(--color-text-muted);
	}

	.totals {
		margin: 0;
	}

	.totals div {
		display: flex;
		justify-content: space-between;
		gap: var(--space);
		padding: 0.25rem 0;
		border-bottom: 1px solid var(--color-text-muted);
	}

	.totals dt,
	.totals dd {
		margin: 0;
	}

	.facts {
		display: grid;
		grid-template-columns: max-content minmax(0, 1fr);
		gap: 0.125rem 0.75rem;
		margin: 0;
	}

	.facts div {
		display: contents;
	}

	.facts dt {
		color: var(--color-text-muted);
	}

	.facts dd {
		margin: 0;
		overflow-wrap: anywhere;
	}

	summary {
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
		cursor: pointer;
	}

	.choice {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		min-height: var(--tap-target);
	}

	.choice input {
		flex: none;
		width: 1.5rem;
		height: 1.5rem;
		accent-color: var(--color-primary);
	}

	.actions {
		display: grid;
		gap: 0.5rem;
		margin: var(--space) 0;
	}
</style>
