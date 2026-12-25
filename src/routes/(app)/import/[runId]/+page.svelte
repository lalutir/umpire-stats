<script lang="ts">
	import { resolve } from '$app/paths';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import NameReview from '$lib/components/NameReview.svelte';
	import TournamentSuggestion from '$lib/components/TournamentSuggestion.svelte';
	import { formatGrade } from '$lib/format';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let { data, form } = $props();

	const previewing = $derived(data.run.status === 'previewed');

	function reasonText(code: string | null): string | null {
		if (!code) return null;
		const reasons = nl.import.reasons as Record<string, string>;
		return reasons[code] ?? nl.import.reasons.unknown;
	}

	function warningText(code: string): string {
		if (code.startsWith('header_mismatch:')) {
			const fields = nl.import.warnings.fields as Record<string, string>;
			const field = code.slice('header_mismatch:'.length);
			return fill(nl.import.warnings.header_mismatch, { field: fields[field] ?? field });
		}
		const text = (nl.import.warnings as Record<string, unknown>)[code];
		return typeof text === 'string' ? text : code;
	}

	function statusText(status: string): string {
		const set = previewing ? nl.import.fileStatus.preview : nl.import.fileStatus.done;
		return (set as Record<string, string>)[status] ?? status;
	}

	function sourceText(source: string | null): string {
		return (nl.import.source as Record<string, string>)[source ?? 'unknown'];
	}

	function disciplineText(discipline: string | null): string {
		return discipline === 'outdoor'
			? nl.import.discipline.outdoor
			: discipline === 'indoor'
				? nl.import.discipline.indoor
				: nl.import.discipline.unknown;
	}

	function countText(count: number, one: string, many: string): string {
		return count === 1 ? one : fill(many, { count });
	}

	function cardsLinkText(count: number): string {
		if (count === 0) return nl.import.cardsLinkNone;
		return count === 1 ? nl.import.cardsLinkOne : fill(nl.import.cardsLinkMany, { count });
	}

	const introText = $derived(
		data.run.status === 'previewed'
			? nl.import.run.previewIntro
			: data.run.status === 'applied'
				? nl.import.run.appliedIntro
				: data.run.status === 'discarded'
					? nl.import.run.discardedIntro
					: nl.import.run.undoneIntro
	);
</script>

<svelte:head>
	<title>{nl.import.run.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<p><a href={resolve(toPublic('/import') as '/')}>{nl.import.run.back}</a></p>
	<h1>{fill(nl.import.run.heading, { when: data.run.startedText })}</h1>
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
		<p class="status" role="status">{countText(form.undone, nl.import.run.undoneOne, nl.import.run.undoneMany)}</p>
	{/if}
	{#if data.staleChoice}
		<p class="status" role="status">{nl.import.run.staleChoice}</p>
	{/if}

	{#snippet fileList()}
		<section aria-labelledby="files-heading">
			<h2 id="files-heading">{nl.import.run.files}</h2>
			<ul class="cards">
				{#each data.files as file (file.rowId)}
					<li class="card" data-status={file.status}>
						<p class="title">{file.fileName}</p>
						<p>
							<strong>{statusText(file.status)}</strong>
							{#if file.source}
								<span> · {sourceText(file.source)}</span>
							{/if}
							{#if file.score10 !== null}
								<span> · {nl.import.run.grade} {formatGrade(file.score10)}</span>
							{/if}
						</p>
						{#if reasonText(file.reason)}
							<p class="reason">{reasonText(file.reason)}</p>
						{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/snippet}

	{#if previewing && data.preview}
		{@const preview = data.preview}
		<form method="POST" action={toPublic('?/confirm')}>
			<section aria-labelledby="totals-heading">
				<h2 id="totals-heading">{nl.import.run.totals}</h2>
				<dl class="totals">
					{#each Object.entries(nl.import.totals) as [key, label] (key)}
						<div>
							<dt>{label}</dt>
							<dd>{preview.totals[key as keyof typeof preview.totals]}</dd>
						</div>
					{/each}
				</dl>
			</section>

			{@render fileList()}

			<NameReview names={preview.names} />

			<section aria-labelledby="matches-heading">
				<h2 id="matches-heading">{nl.import.run.matches}</h2>
				{#if preview.groups.length === 0}
					<p>{nl.import.run.noMatches}</p>
				{/if}
				{#each preview.groups as group (group.id)}
					<article class="card">
						<h3>{group.whenText} · {group.home} – {group.away}</h3>
						<p>
							<strong>{nl.import.target[group.target]}</strong>
							<span> · {disciplineText(group.discipline)}</span>
							{#if group.classLabel}<span> · {group.classLabel}</span>{/if}
						</p>
						{#if group.round}
							<p>
								{fill(nl.import.competitionSplit, {
									competition: group.competition ?? '',
									round: group.round
								})}
							</p>
						{/if}
						{#if group.cardsUnknown}
							<p class="reason">{nl.import.cardsUnknown}</p>
						{/if}
						{#each group.warnings as warning (warning)}
							<p class="reason">{warningText(warning)}</p>
						{/each}

						{#if group.event}
							<TournamentSuggestion
								suggestion={group.event}
								match={`${group.home} – ${group.away}, ${group.whenText}`}
								named={group.event.named}
							/>
						{/if}

						{#if group.conflicts.length > 0}
							<h4>{nl.import.conflict.heading}</h4>
							<p>{nl.import.conflict.intro}</p>
							{#each group.conflicts as conflict (conflict.source)}
								<fieldset>
									<legend>{fill(nl.import.conflict.legend, { source: sourceText(conflict.source) })}</legend>
									<p>
										{nl.import.conflict.existing}: <strong>{formatGrade(conflict.existing)}</strong>
										· {nl.import.conflict.incoming}: <strong>{formatGrade(conflict.incoming)}</strong>
									</p>
									<label class="choice">
										<input
											type="radio"
											name={`grade.${group.id}.${conflict.source}`}
											value="keep"
											checked={conflict.decision === 'keep'}
										/>
										<span>{nl.import.conflict.keep}</span>
									</label>
									<label class="choice">
										<input
											type="radio"
											name={`grade.${group.id}.${conflict.source}`}
											value="replace"
											checked={conflict.decision === 'replace'}
										/>
										<span>{nl.import.conflict.replace}</span>
									</label>
								</fieldset>
							{/each}
						{/if}

						{#if group.noteConflicts.length > 0}
							<h4>{nl.import.noteConflict.heading}</h4>
							<p>{nl.import.noteConflict.intro}</p>
							{#each group.noteConflicts as conflict (conflict.ref)}
								<fieldset>
									<legend>
										{fill(nl.import.noteConflict.legend, { source: sourceText(conflict.source) })}
									</legend>
									<p class="hint">{nl.import.noteConflict.existing}</p>
									<p class="note">{conflict.existing || nl.import.noteConflict.cleared}</p>
									<p class="hint">{nl.import.noteConflict.incoming}</p>
									<p class="note">{conflict.incoming}</p>
									<label class="choice">
										<input
											type="radio"
											name={`note.${conflict.ref}`}
											value="keep"
											checked={conflict.decision === 'keep'}
										/>
										<span>{nl.import.noteConflict.keep}</span>
									</label>
									<label class="choice">
										<input
											type="radio"
											name={`note.${conflict.ref}`}
											value="replace"
											checked={conflict.decision === 'replace'}
										/>
										<span>{nl.import.noteConflict.replace}</span>
									</label>
								</fieldset>
							{/each}
						{/if}

						{#if group.candidates.length > 0}
							<h4>{nl.import.link.heading}</h4>
							<p>{nl.import.link.intro}</p>
							<fieldset>
								<legend>{nl.import.link.legend}</legend>
								<label class="choice">
									<input type="radio" name={`link.${group.id}`} value="" checked={!group.chosenLink} />
									<span>{nl.import.link.newOne}</span>
								</label>
								{#each group.candidates as candidate (candidate.matchId)}
									<label class="choice">
										<input
											type="radio"
											name={`link.${group.id}`}
											value={candidate.matchId}
											checked={group.chosenLink === candidate.matchId}
										/>
										<span>
											{candidate.seqInSeason === null
												? nl.import.link.candidateUnnumbered
												: fill(nl.import.link.candidate, { seq: candidate.seqInSeason })}
											{#if candidate.partnerName}
												<span> · {fill(nl.import.link.partner, { partner: candidate.partnerName })}</span>
											{/if}
											{#if candidate.partnerMatches}
												<span> · {nl.import.link.partnerMatches}</span>
											{/if}
										</span>
									</label>
									<div class="compare">
										<p class="reason">
											{fill(nl.import.link.cards, {
												green: candidate.cards.green ?? '?',
												yellow: candidate.cards.yellow ?? '?',
												red: candidate.cards.red ?? '?'
											})}
										</p>
										{#if candidate.grades.length === 0}
											<p class="reason">{nl.import.link.noOverlap}</p>
										{:else}
											<table>
												<caption class="visually-hidden">{nl.import.link.compareCaption}</caption>
												<thead>
													<tr>
														<th scope="col">{nl.import.link.source}</th>
														<th scope="col">{nl.import.link.inStored}</th>
														<th scope="col">{nl.import.link.inForm}</th>
														<th scope="col">{nl.import.link.result}</th>
													</tr>
												</thead>
												<tbody>
													{#each candidate.grades as row (row.source)}
														<tr>
															<th scope="row">{sourceText(row.source)}</th>
															<td>{formatGrade(row.existing)}</td>
															<td>{formatGrade(row.incoming)}</td>
															<td>{row.equal ? nl.import.link.equal : nl.import.link.differs}</td>
														</tr>
													{/each}
												</tbody>
											</table>
										{/if}
									</div>
								{/each}
							</fieldset>
						{/if}
					</article>
				{/each}
			</section>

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
		<section aria-labelledby="totals-heading">
			<h2 id="totals-heading">{nl.import.run.totals}</h2>
			<dl class="totals">
				<div>
					<dt>{nl.import.fileStatus.done.created}</dt>
					<dd>{data.run.counts.created}</dd>
				</div>
				<div>
					<dt>{nl.import.fileStatus.done.updated}</dt>
					<dd>{data.run.counts.updated}</dd>
				</div>
				<div>
					<dt>{nl.import.fileStatus.done.skipped}</dt>
					<dd>{data.run.counts.skipped}</dd>
				</div>
				<div>
					<dt>{nl.import.fileStatus.done.failed}</dt>
					<dd>{data.run.counts.failed}</dd>
				</div>
			</dl>
		</section>

		{@render fileList()}

		{#if data.cardsMissing !== null}
			<p>
				<a href={resolve(toPublic('/matches/cards-missing') as '/')}>{cardsLinkText(data.cardsMissing)}</a>
			</p>
		{/if}

		{#if data.run.status === 'applied'}
			<section aria-labelledby="undo-heading">
				<h2 id="undo-heading">{nl.import.run.undo}</h2>
				<p>{nl.import.run.undoIntro}</p>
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
		margin: 0 0 0.5rem;
		font-size: 1.05rem;
	}

	h4 {
		margin: var(--space) 0 0.25rem;
		font-size: 1rem;
	}

	.status {
		padding: 0.5rem var(--space);
		border: 2px solid var(--color-primary);
		border-radius: 0.5rem;
		background: var(--color-surface);
	}

	.cards {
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

	/* A failed file has a heavier border: the text says it too, colour is never the only signal. */
	.card[data-status='failed'] {
		border-width: 4px;
	}

	.card p {
		margin: 0 0 0.25rem;
	}

	.title {
		font-weight: 600;
	}

	.note {
		white-space: pre-wrap;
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

	.compare {
		margin: 0 0 var(--space) 2.25rem;
	}

	table {
		border-collapse: collapse;
		width: 100%;
	}

	th,
	td {
		padding: 0.25rem 0.5rem;
		border-bottom: 1px solid var(--color-text-muted);
		text-align: left;
	}

	.actions {
		display: grid;
		gap: 0.5rem;
		margin: var(--space) 0;
	}
</style>
