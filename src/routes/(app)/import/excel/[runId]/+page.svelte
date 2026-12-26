<script lang="ts">
	import { resolve } from '$app/paths';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import NameReview from '$lib/components/NameReview.svelte';
	import { formatDate, formatGrade } from '$lib/format';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let { data, form } = $props();

	const text = nl.importExcel;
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

	// The date and time in the heading stay on one line: "21-12-" / "2026 06:21" is hard to read.
	const whenText = $derived(
		data.run.startedText.replaceAll('-', '\u2011').replaceAll(' ', '\u00a0')
	);

	const scopeText = (scope: string) => (text.scope as Record<string, string>)[scope] ?? scope;
	const sourceText = (source: string) => (nl.import.source as Record<string, string>)[source] ?? source;
	const colourText = (colour: string) => (text.cardColours as Record<string, string>)[colour] ?? colour;
	const fieldText = (field: string) => (text.fields as Record<string, string>)[field] ?? field;

	function countText(count: number, one: string, many: string): string {
		return count === 1 ? one : fill(many, { count });
	}

	/** 'unknown_divider:self' -> the sentence for that flag with the source filled in. */
	function flagText(code: string): string {
		const at = code.indexOf(':');
		const name = at < 0 ? code : code.slice(0, at);
		const arg = at < 0 ? '' : code.slice(at + 1);
		const texts = text.flags as Record<string, string>;
		return fill(texts[name] ?? texts.unknown, {
			source: sourceText(arg),
			colour: colourText(arg),
			field: fieldText(arg)
		});
	}

	function reasonText(code: string | null): string | null {
		if (!code) return null;
		const reasons = text.reasons as Record<string, string>;
		return reasons[code] ?? reasons.unknown;
	}

	function warningText(code: string): string {
		const texts = text.warningTexts as Record<string, string>;
		const at = code.indexOf(':');
		const name = at < 0 ? code : code.slice(0, at);
		const rest = at < 0 ? '' : code.slice(at + 1);
		if (name === 'sheet_absent') {
			return fill(texts.sheet_absent, { sheet: rest });
		}
		if (name === 'many_changes') {
			const [scope, season, changed, total] = rest.split(':');
			return fill(texts.many_changes, { scope: scopeText(scope), season, changed, total });
		}
		if (name === 'similar_names') {
			const [a, b] = rest.split('|');
			return fill(texts.similar_names, { a, b });
		}
		if (name === 'tournament_failed') {
			const split = rest.lastIndexOf(':');
			return fill(texts.tournament_failed, {
				competition: rest.slice(0, split),
				season: rest.slice(split + 1)
			});
		}
		return texts.unknown;
	}

	function valueText(field: string, value: string | number | null): string {
		if (value === null) return text.diffs.empty;
		if (typeof value === 'number' && (field.startsWith('grade_') || field === 'legacy')) {
			return formatGrade(value);
		}
		return String(value);
	}

	function diffText(diff: { field: string; before: string | number | null; after: string | number | null }) {
		return fill(text.diffs.line, {
			field: fieldText(diff.field),
			before: valueText(diff.field, diff.before),
			after: valueText(diff.field, diff.after)
		});
	}

	function rowStatusText(row: { status: string; reason: string | null }): string {
		const set = previewing ? text.rowStatus.preview : text.rowStatus.done;
		const key = row.reason === 'shifted_kept' ? 'held' : row.status;
		return (set as Record<string, string>)[key] ?? row.status;
	}

	function gradesText(grades: Array<{ source: string; score10: number }>): string {
		return grades.map((grade) => `${sourceText(grade.source)} ${formatGrade(grade.score10)}`).join(' · ');
	}

	function candidateTitle(link: {
		date: string | null;
		homeTeam: string | null;
		awayTeam: string | null;
		classLabel: string | null;
	}): string {
		const teams =
			link.homeTeam && link.awayTeam
				? `${link.homeTeam} – ${link.awayTeam}`
				: text.decisions.link.unknownTeams;
		const date = link.date ? formatDate(link.date) : text.decisions.link.noDate;
		const parts = [date, teams];
		if (link.classLabel) parts.push(link.classLabel);
		return parts.join(' · ');
	}

	function tournamentText(t: {
		status: string;
		score10: number | null;
		existing: number | null;
	}): string {
		const texts = text.tournaments as Record<string, string>;
		return fill(texts[t.status] ?? texts.none, {
			score: t.score10 === null ? '' : formatGrade(t.score10),
			existing: t.existing === null ? '' : formatGrade(t.existing)
		});
	}

	// A row that could be linked but is not (it would become a new match) has to be seen.
	const linked = (row: { kind: string; needsDecision: boolean; choice: string }) =>
		row.kind === 'link' && !row.needsDecision && row.choice !== 'new';
	const needing = $derived(data.decisionRows.filter((row) => !linked(row)));
	const automatic = $derived(data.decisionRows.filter(linked));
	const nothingNew = $derived(
		data.run.status === 'applied' &&
			data.totals !== null &&
			data.totals.created + data.totals.updated + data.totals.tournamentGrades === 0
	);
</script>

<svelte:head>
	<title>{text.run.title} - {nl.app.name}</title>
</svelte:head>

{#snippet totalsBlock()}
	{#if data.totals}
		{@const totals = data.totals}
		<section aria-labelledby="totals-heading">
			<h2 id="totals-heading">{text.run.totals}</h2>
			<dl class="totals">
				{#each Object.entries(text.totals) as [key, label] (key)}
					<div>
						<dt>{label}</dt>
						<dd>{totals[key as keyof typeof totals]}</dd>
					</div>
				{/each}
			</dl>
		</section>
	{/if}
{/snippet}

{#snippet warningsBlock()}
	{#if data.warnings.length > 0}
		<section aria-labelledby="warnings-heading">
			<h2 id="warnings-heading">{text.run.warnings}</h2>
			<ul class="plain">
				{#each data.warnings as warning (warning)}
					<li class="card warning">{warningText(warning)}</li>
				{/each}
			</ul>
		</section>
	{/if}
{/snippet}

{#snippet tournamentsBlock()}
	{#if data.tournaments.length > 0}
		<section aria-labelledby="tournaments-heading">
			<h2 id="tournaments-heading">{text.tournaments.heading}</h2>
			<p>{text.tournaments.intro}</p>
			<ul class="plain">
				{#each data.tournaments as t (`${t.competition}|${t.season}`)}
					<li class="card">
						<p class="title">
							{fill(text.tournaments.line, {
								competition: t.competition,
								season: t.season,
								rows: t.rows
							})}
						</p>
						<p>{tournamentText(t)}</p>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
{/snippet}

{#snippet problemsBlock()}
	{#if data.problems.length > 0}
		<section aria-labelledby="problems-heading">
			<h2 id="problems-heading">{text.problems.heading}</h2>
			<ul class="plain">
				{#each data.problems as problem (`${problem.sheet}|${problem.rowNo}`)}
					<li class="card" data-status="failed">
						<p class="title">
							{fill(text.notes.rowLabel, { sheet: problem.sheet, row: problem.rowNo })}
						</p>
						<p class="reason">{reasonText(problem.reason)}</p>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
{/snippet}

{#snippet notesBlock()}
	{#if data.notes.length > 0}
		<section aria-labelledby="notes-heading">
			<h2 id="notes-heading">{text.notes.heading}</h2>
			<details>
				<summary>{fill(text.notes.summary, { count: data.notes.length })}</summary>
				<p>{text.notes.intro}</p>
				<ul class="plain">
					{#each data.notes as note (`${note.sheet}|${note.rowNo}`)}
						<li class="card">
							<p class="title">{fill(text.notes.rowLabel, { sheet: note.sheet, row: note.rowNo })}</p>
							{#each note.flags as flag (flag)}
								<p class="reason">{flagText(flag)}</p>
							{/each}
						</li>
					{/each}
				</ul>
			</details>
		</section>
	{/if}
{/snippet}

{#snippet rowsBlock()}
	<section aria-labelledby="rows-heading">
		<h2 id="rows-heading">{fill(text.rows.heading, { count: data.rows.length })}</h2>
		{#if data.rows.length === 0}
			<p>{text.rows.none}</p>
		{:else}
			<details>
				<summary>{text.rows.show}</summary>
				<!-- A list, not a table: five columns do not fit a phone without breaking words. -->
				<ul class="plain" aria-label={text.rows.caption}>
					{#each data.rows as row (`${row.sheet}|${row.rowNo}`)}
						<li class="row" data-status={row.status}>
							<p class="title">{fill(text.notes.rowLabel, { sheet: row.sheet, row: row.rowNo })}</p>
							<dl class="facts">
								{#if row.seq !== null}
									<div>
										<dt>{text.rows.seq}</dt>
										<dd>{row.seq}</dd>
									</div>
								{/if}
								<div>
									<dt>{text.rows.partner}</dt>
									<dd>{row.partner ?? text.rows.unknownPartner}</dd>
								</div>
								{#if row.grades.length > 0}
									<div>
										<dt>{text.rows.grades}</dt>
										<dd>{gradesText(row.grades)}</dd>
									</div>
								{/if}
								<div>
									<dt>{text.rows.status}</dt>
									<dd>
										<strong>{rowStatusText(row)}</strong>
										{#if row.reason && row.status === 'failed'}
											<span class="reason"> · {reasonText(row.reason)}</span>
										{/if}
									</dd>
								</div>
							</dl>
						</li>
					{/each}
				</ul>
			</details>
		{/if}
	</section>
{/snippet}

{#snippet decisionFieldset(row: (typeof data.decisionRows)[number])}
	<fieldset>
		<legend>
			{fill(text.decisions.rowLabel, {
				sheet: row.sheet,
				row: row.rowNo,
				season: row.season ?? '',
				seq: row.seq ?? ''
			})}
		</legend>
		{#if row.partner}
			<p>{fill(text.decisions.partner, { partner: row.partner })}</p>
		{/if}
		{#if row.kind === 'shifted' && row.shifted}
			<p>
				{fill(text.decisions.shifted.intro, {
					existing: row.shifted.existingPartner ?? text.rows.unknownPartner,
					sheet: row.shifted.sheetPartner ?? text.rows.unknownPartner
				})}
			</p>
			{#if row.diffs.length > 0}
				<h3>{text.diffs.heading}</h3>
				<ul class="plain">
					{#each row.diffs as diff (diff.field)}
						<li>{diffText(diff)}</li>
					{/each}
				</ul>
			{/if}
			<p class="question">{text.decisions.shifted.legend}</p>
			<label class="choice">
				<input type="radio" name={`row.${row.ref}`} value="keep" checked={row.choice === 'keep'} />
				<span>{text.decisions.shifted.keep}</span>
			</label>
			<label class="choice">
				<input type="radio" name={`row.${row.ref}`} value="apply" checked={row.choice === 'apply'} />
				<span>{text.decisions.shifted.apply}</span>
			</label>
		{:else}
			<p>{text.decisions.link.intro}</p>
			<p class="question">{text.decisions.link.legend}</p>
			<label class="choice">
				<input type="radio" name={`row.${row.ref}`} value="new" checked={row.choice === 'new'} />
				<span>{text.decisions.link.newOne}</span>
			</label>
			{#each row.links as link (link.matchId)}
				<!-- The cards and the grade comparison below belong to this candidate: the radio reads them
				     as its description. -->
				<label class="choice">
					<input
						type="radio"
						name={`row.${row.ref}`}
						value={link.matchId}
						checked={row.choice === link.matchId}
						aria-describedby={`compare-${row.ref}-${link.matchId}`}
					/>
					<span>
						{candidateTitle(link)}
						<span class="reason">
							· {link.tier === 'strict' ? text.decisions.link.strict : text.decisions.link.near}
						</span>
					</span>
				</label>
				<div class="compare" id={`compare-${row.ref}-${link.matchId}`}>
					<p class="reason">
						{fill(text.decisions.link.cards, {
							green: link.cards.green ?? '?',
							yellow: link.cards.yellow ?? '?',
							red: link.cards.red ?? '?'
						})}
					</p>
					{#if link.grades.length === 0}
						<p class="reason">{text.decisions.link.noOverlap}</p>
					{:else}
						<!-- One line per grade source: a four-column table does not fit next to the radio on a phone. -->
						<ul class="plain grades">
							{#each link.grades as grade (grade.source)}
								<li>
									<strong>{sourceText(grade.source)}</strong>:
									{text.decisions.link.inSheet}
									{formatGrade(grade.sheet)} · {text.decisions.link.inMatch}
									{formatGrade(grade.existing)} ·
									<strong>
										{grade.equal ? text.decisions.link.equal : text.decisions.link.differs}
									</strong>
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			{/each}
		{/if}
	</fieldset>
{/snippet}

<main>
	<p><a href={resolve(toPublic('/import/excel') as '/')}>{text.run.back}</a></p>
	<h1>{fill(text.run.heading, { when: whenText })}</h1>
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
					text: countText(
						form.blocked,
						nl.import.run.undoBlockedOne,
						nl.import.run.undoBlockedMany
					)
				}
			]}
		/>
	{:else if form && 'undone' in form && typeof form.undone === 'number'}
		<p class="status" role="status">
			{countText(form.undone, nl.import.run.undoneOne, nl.import.run.undoneMany)}
		</p>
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
			{@render warningsBlock()}
			<NameReview names={data.names} />

			{#if needing.length > 0}
				<section aria-labelledby="decisions-heading">
					<h2 id="decisions-heading">{text.decisions.heading}</h2>
					<p>{text.decisions.intro}</p>
					{#each needing as row (row.ref)}
						{@render decisionFieldset(row)}
					{/each}
				</section>
			{/if}
			{#if automatic.length > 0}
				<section aria-labelledby="automatic-heading">
					<h2 id="automatic-heading">{text.decisions.autoHeading}</h2>
					<details>
						<summary>{fill(text.decisions.autoSummary, { count: automatic.length })}</summary>
						{#each automatic as row (row.ref)}
							{@render decisionFieldset(row)}
						{/each}
					</details>
				</section>
			{/if}

			{@render tournamentsBlock()}
			{@render problemsBlock()}
			{@render notesBlock()}
			{@render rowsBlock()}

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
		{@render warningsBlock()}
		{@render tournamentsBlock()}
		{@render problemsBlock()}
		{@render notesBlock()}
		{@render rowsBlock()}

		{#if data.run.status === 'applied'}
			<p><a href={resolve(toPublic(`/import/excel/${data.run.id}/report`) as '/')}>{text.run.report}</a></p>
			<p><a href={resolve(toPublic('/matches/bulk') as '/')}>{text.run.bulk}</a></p>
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

	.status {
		padding: 0.5rem var(--space);
		border: 2px solid var(--color-primary);
		border-radius: 0.5rem;
		background: var(--color-surface);
	}

	/* The state ("Voorbeeld, nog niet bevestigd") is the headline of the banner; the sentence follows. */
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

	/* A failed row has a heavier border: the text says it too, colour is never the only signal. */
	.card[data-status='failed'],
	.card.warning {
		border-width: 4px;
	}

	.card p {
		margin: 0 0 0.25rem;
	}

	.title {
		font-weight: 600;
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

	details {
		margin-bottom: var(--space);
	}

	/* display: flex drops the browser's disclosure marker, so draw one: a triangle that turns down
	   when the section is open. Not text, so a screen reader does not read it. */
	summary {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
		cursor: pointer;
		list-style: none;
	}

	summary::-webkit-details-marker {
		display: none;
	}

	summary::before {
		content: '';
		flex: none;
		border-style: solid;
		border-width: 0.4rem 0 0.4rem 0.65rem;
		border-color: transparent transparent transparent currentColor;
	}

	details[open] > summary::before {
		transform: rotate(90deg);
	}

	fieldset {
		margin: 0 0 var(--space);
		padding: 0.5rem var(--space);
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
	}

	legend {
		padding: 0 0.25rem;
		font-weight: 600;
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

	/* The question above a set of radios; the fieldset legend only names the row. */
	.question {
		margin: var(--space) 0 0;
		font-weight: 600;
	}

	.compare {
		margin: 0 0 var(--space) 2.25rem;
		overflow-wrap: anywhere;
	}

	.compare p,
	.grades li {
		margin: 0 0 0.25rem;
	}

	/* One sheet row per item, ruled like the totals above. A failed row gets a heavier rule: the
	   status text says it too, colour is never the only signal. */
	.row {
		padding: 0.5rem 0;
		border-bottom: 1px solid var(--color-text-muted);
	}

	.row[data-status='failed'] {
		border-bottom-width: 4px;
	}

	.row p {
		margin: 0 0 0.25rem;
	}

	/* Label and value side by side, the value wraps inside its own column. */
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

	.actions {
		display: grid;
		gap: 0.5rem;
		margin: var(--space) 0;
	}
</style>
