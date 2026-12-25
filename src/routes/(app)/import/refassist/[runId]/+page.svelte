<script lang="ts">
	import TournamentSuggestion from '$lib/components/TournamentSuggestion.svelte';
	import { resolve } from '$app/paths';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import NameReview from '$lib/components/NameReview.svelte';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import { MAX_NAME, MAX_SHORT } from '$lib/match-form';
	import { toPublic } from '$lib/urls';

	let { data, form } = $props();

	const text = nl.importRefassist;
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

	const failed = $derived(data.rows.filter((row) => row.status === 'failed'));
	/** Rows with something to choose: a link, a skipped card or a difference. */
	const choices = $derived(
		data.rows.filter(
			(row) => row.ref && (row.links.length > 0 || row.includable || row.diffs.length > 0)
		)
	);
	const nothingNew = $derived(
		data.run.status === 'applied' &&
			data.totals !== null &&
			data.totals.created + data.totals.updated + data.totals.cancelled === 0
	);

	type Row = (typeof data.rows)[number];

	const lookup = (texts: object, key: string, fallback: string = key) =>
		(texts as Record<string, string>)[key] ?? fallback;

	const reasonText = (code: string | null) =>
		code ? lookup(text.reasons, code, text.reasons.unknown) : null;

	const teamsText = (row: { home: string | null; away: string | null }) =>
		row.home && row.away ? `${row.home} – ${row.away}` : text.decisions.unknownTeams;

	const cardTitle = (row: Row) =>
		[row.date ?? text.decisions.noDate, row.time, teamsText(row)].filter(Boolean).join(' · ');

	function linkText(link: Row['links'][number]): string {
		const title = [link.date ?? text.decisions.noDate, teamsText(link), link.partnerName]
			.filter(Boolean)
			.join(' · ');
		return link.kind === 'excel'
			? fill(text.decisions.excel, { seq: link.seq ?? '', title })
			: fill(text.decisions.fixture, { title });
	}

	function diffText(diff: Row['diffs'][number]): string {
		const codes: Partial<Record<typeof diff.field, object>> = {
			status: text.matchStatus,
			discipline: nl.matches.disciplines,
			role: nl.matchList.roles
		};
		const value = (raw: string | null) => {
			if (raw === null) return text.decisions.empty;
			const labels = codes[diff.field];
			return labels ? lookup(labels, raw) : raw;
		};
		return fill(text.decisions.diff, {
			field: lookup(text.diffFields, diff.field),
			before: value(diff.before),
			after: value(diff.after)
		});
	}

	const statusText = (row: Row) =>
		lookup(previewing ? text.rowStatus.preview : text.rowStatus.done, row.status);

	/** The radio that is checked: what the preview did with the card. */
	const linkChoice = (row: Row) =>
		row.reason === 'ambiguous'
			? null
			: (row.chosenLink ?? (row.target === 'linked' ? row.matchId : 'new'));

	/**
	 * What the "new match" radio posts. Beside Excel matches only it is the untouched default and
	 * posts nothing: a team choice on the same form may still reveal the card's own match, which
	 * must then win over creating a duplicate.
	 */
	const newValue = (row: Row) => (row.links.some((link) => link.kind === 'fixture') ? 'new' : '');
</script>

<svelte:head>
	<title>{text.title} - {nl.app.name}</title>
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

{#snippet problemsBlock()}
	{#if failed.length > 0}
		<section aria-labelledby="problems-heading">
			<h2 id="problems-heading">{text.problems.heading}</h2>
			<ul class="plain">
				{#each failed as row (row.rowId)}
					<li class="card" data-status="failed">
						<p class="title">{fill(text.problems.card, { row: row.rowNo })}</p>
						<p>{cardTitle(row)}</p>
						<p class="reason">{reasonText(row.reason)}</p>
					</li>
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
				{#each data.tournaments as entry, index (index)}
					<li class="card">
						{entry.from && entry.to
							? fill(text.tournaments.line, {
									title: entry.title,
									from: entry.from,
									to: entry.to
								})
							: fill(text.tournaments.noDates, { title: entry.title })}
					</li>
				{/each}
			</ul>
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
				<ul class="plain">
					{#each data.rows as row (row.rowId)}
						<li class="row" data-status={row.status}>
							<p class="title">{cardTitle(row)}</p>
							<dl class="facts">
								{#if row.partner}
									<div>
										<dt>{text.rows.partner}</dt>
										<dd>{row.partner}</dd>
									</div>
								{/if}
								{#if row.role}
									<div>
										<dt>{text.rows.role}</dt>
										<dd>{row.role}</dd>
									</div>
								{/if}
								{#if row.competition}
									<div>
										<dt>{text.rows.competition}</dt>
										<dd>{row.competition}</dd>
									</div>
								{/if}
								{#if row.round}
									<div>
										<dt>{text.rows.round}</dt>
										<dd>{row.round}</dd>
									</div>
								{/if}
								<div>
									<dt>{text.rows.status}</dt>
									<dd>
										<strong>{statusText(row)}</strong>
										{#if row.matchStatus}· {lookup(text.matchStatus, row.matchStatus)}{/if}
										{#if row.reason}<span class="reason"> · {reasonText(row.reason)}</span>{/if}
									</dd>
								</div>
							</dl>
							{#each row.flags as flag (flag)}
								<p class="reason">{lookup(text.flags, flag, text.flags.unknown)}</p>
							{/each}
							<!-- A preview's new matches are rolled back, so there is nothing to open yet. -->
							{#if !previewing && row.matchId && row.status !== 'undone' && row.reason !== 'deleted'}
								<p>
									<a href={resolve(toPublic(`/matches/${row.matchId}`) as '/')}>
										{text.rows.open}
										<span class="visually-hidden">({cardTitle(row)})</span>
									</a>
								</p>
							{/if}
						</li>
					{/each}
				</ul>
			</details>
		{/if}
	</section>
{/snippet}

<main>
	<p><a href={resolve(toPublic('/import/refassist') as '/')}>{text.run.back}</a></p>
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
	{:else if form && 'undone' in form && typeof form.undone === 'number'}
		<p class="status" role="status">
			{form.undone === 1
				? nl.import.run.undoneOne
				: fill(nl.import.run.undoneMany, { count: form.undone })}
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
			<p>{text.run.changeHint}</p>

			{#if data.splits.length > 0}
				<section aria-labelledby="splits-heading">
					<h2 id="splits-heading">{text.splits.heading}</h2>
					<p>{text.splits.intro}</p>
					{#each data.splits as split (split.ref)}
						<fieldset>
							<legend>{fill(text.splits.legend, { text: split.text, count: split.cards })}</legend>
							{#if split.tournament}
								<p>{fill(text.splits.tournament, { name: split.tournament })}</p>
							{/if}
							<div class="field">
								<label for={`comp-${split.ref}`}>{text.splits.competition}</label>
								<input
									id={`comp-${split.ref}`}
									name={`comp.${split.ref}`}
									type="text"
									maxlength={MAX_NAME}
									value={split.competition}
								/>
							</div>
							<div class="field">
								<label for={`round-${split.ref}`}>{text.splits.round}</label>
								<input
									id={`round-${split.ref}`}
									name={`round.${split.ref}`}
									type="text"
									maxlength={MAX_SHORT}
									value={split.round ?? ''}
								/>
							</div>
						</fieldset>
					{/each}
				</section>
			{/if}

			{#if data.competitions.length > 0}
				<section aria-labelledby="competitions-heading">
					<h2 id="competitions-heading">{text.competitions.heading}</h2>
					<p>{text.competitions.intro}</p>
					{#each data.competitions as entry (entry.ref)}
						<div class="field">
							<label for={`scope-${entry.ref}`}>
								{fill(text.competitions.label, { name: entry.name, season: entry.season })}
							</label>
							<select id={`scope-${entry.ref}`} name={`scope.${entry.ref}`}>
								{#each ['national', 'district', 'other'] as const as scope (scope)}
									<option value={scope} selected={entry.scope === scope}>
										{nl.matchList.scopes[scope]}
									</option>
								{/each}
							</select>
						</div>
					{/each}
				</section>
			{/if}

			<NameReview names={data.names} />

			{#if choices.length > 0}
				<section aria-labelledby="decisions-heading">
					<h2 id="decisions-heading">{text.decisions.heading}</h2>
					{#each choices as row (row.rowId)}
						<fieldset>
							<legend>{cardTitle(row)}</legend>
							{#if row.reason}<p class="reason">{reasonText(row.reason)}</p>{/if}
							{#if row.includable && !row.reason}
								{#each row.flags as flag (flag)}
									<p class="reason">{lookup(text.flags, flag, text.flags.unknown)}</p>
								{/each}
							{/if}
							{#if row.links.length > 0}
								<p class="question">{text.decisions.linkLegend}</p>
								<label class="choice">
									<input
										type="radio"
										name={`link.${row.ref}`}
										value={newValue(row)}
										checked={linkChoice(row) === 'new'}
									/>
									<span>{text.decisions.linkNew}</span>
								</label>
								{#each row.links as link (link.matchId)}
									<label class="choice">
										<input
											type="radio"
											name={`link.${row.ref}`}
											value={link.matchId}
											checked={linkChoice(row) === link.matchId}
										/>
										<span>{linkText(link)}</span>
									</label>
								{/each}
							{/if}
							{#if row.diffs.length > 0}
								<p>{text.decisions.differs}</p>
								<ul>
									{#each row.diffs as diff (diff.field)}
										<li>{diffText(diff)}</li>
									{/each}
								</ul>
							{/if}
							{#if row.includable || row.diffs.length > 0}
								<label class="choice">
									<input
										type="checkbox"
										name={`row.${row.ref}`}
										value="apply"
										checked={row.applied}
									/>
									<span>{row.includable ? text.decisions.include : text.decisions.apply}</span>
								</label>
							{/if}
						</fieldset>
					{/each}
				</section>
			{/if}

			{#if data.missing.length > 0}
				<section aria-labelledby="missing-heading">
					<h2 id="missing-heading">{text.missing.heading}</h2>
					<p class="notice">{text.missing.intro}</p>
					{#each data.missing as entry (entry.ref)}
						<label class="choice">
							<input
								type="checkbox"
								name={`cancel.${entry.ref}`}
								value="apply"
								checked={entry.cancel}
							/>
							<span>
								{fill(text.missing.cancel, {
									title: `${entry.date ?? text.decisions.noDate} · ${teamsText(entry)}`
								})}
							</span>
						</label>
					{/each}
				</section>
			{/if}

			{#if data.events.length > 0}
				<section aria-labelledby="events-heading">
					<h2 id="events-heading">{nl.tournaments.suggestion.legend}</h2>
					{#each data.events as event (event.ref)}
						{@const row = data.rows.find((entry) => entry.ref === event.ref)}
						<TournamentSuggestion
							suggestion={event}
							match={row ? cardTitle(row) : text.decisions.unknownTeams}
							named={event.named}
						/>
					{/each}
				</section>
			{/if}

			{@render tournamentsBlock()}
			{@render problemsBlock()}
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
		{#if data.missing.some((entry) => entry.cancel)}
			<section aria-labelledby="cancelled-heading">
				<h2 id="cancelled-heading">{text.missing.done}</h2>
				<ul>
					{#each data.missing.filter((entry) => entry.cancel) as entry (entry.ref)}
						<li>{entry.date ?? text.decisions.noDate} · {teamsText(entry)}</li>
					{/each}
				</ul>
			</section>
		{/if}
		{@render tournamentsBlock()}
		{@render problemsBlock()}
		{@render rowsBlock()}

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

	.card[data-status='failed'] {
		border-width: 4px;
	}

	.card p {
		margin: 0 0 0.25rem;
	}

	.title {
		font-weight: 600;
		overflow-wrap: anywhere;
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

	summary {
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
		cursor: pointer;
	}

	fieldset {
		min-width: 0;
		margin: 0 0 var(--space);
		padding: 0.5rem var(--space);
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
		overflow-wrap: anywhere;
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
		overflow-wrap: anywhere;
	}

	.choice input {
		flex: none;
		width: 1.5rem;
		height: 1.5rem;
		accent-color: var(--color-primary);
	}

	.question {
		margin: var(--space) 0 0;
		font-weight: 600;
	}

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
