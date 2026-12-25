<script lang="ts">
	import { resolve } from '$app/paths';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let { data, form } = $props();

	const text = nl.detail;
	const history = nl.history;
	const numbered = (template: string, number: number) =>
		template.replace('{number}', String(number));
</script>

<svelte:head>
	<title>{data.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<p><a class="back" href={resolve(toPublic('/matches') as '/')}>{text.back}</a></p>
	<h1>{data.title}</h1>

	{#if form?.problem}
		<ErrorSummary problems={[{ text: text.errors[form.problem] }]} />
	{:else if data.done}
		<p class="notice" role="status">{text.done[data.done]}</p>
	{/if}

	{#if data.deleted}
		<p class="notice">{text.deletedNotice}</p>
		<form method="POST" action={toPublic('?/undelete')}>
			<button class="button block" type="submit">{text.undelete}</button>
		</form>
	{:else}
		<p>
			<a class="button block" href={resolve(toPublic(`/matches/${data.id}/edit`) as '/')}>
				{text.edit}
			</a>
		</p>
	{/if}

	{#if data.linked}
		<p>
			{nl.matches.tournament}:
			<a class="back" href={resolve(toPublic(`/tournaments/${data.linked.id}`) as '/')}>
				{data.linked.name}
			</a>
		</p>
	{/if}

	<h2>{text.data}</h2>
	<dl>
		{#each data.fields as field (field.label)}
			<dt>{field.label}</dt>
			<dd>{field.value}</dd>
		{/each}
	</dl>

	<h2>{text.grades}</h2>
	{#if data.grades.length === 0 && data.tournamentGrade === null}
		<p>{text.noGrades}</p>
	{:else}
		<dl>
			{#each data.grades as grade (grade.label)}
				<dt>{grade.label}</dt>
				<dd>{grade.score}</dd>
			{/each}
			{#if data.overall !== null}
				<dt>{text.overall}</dt>
				<dd>{data.overall}</dd>
			{/if}
			{#if data.tournamentGrade !== null}
				<dt>{text.tournamentGrade}</dt>
				<dd>{data.tournamentGrade}</dd>
			{/if}
		</dl>
	{/if}

	{#if data.notes.length > 0}
		<h2>{nl.matches.feedbackNotes}</h2>
		{#each data.notes as note (note.label)}
			<h3>{note.label}</h3>
			{#if note.meta}<p class="hint">{note.meta}</p>{/if}
			<p class="note">{note.body}</p>
		{/each}
	{/if}

	{#if !data.deleted}
		<details>
			<summary>{text.delete}</summary>
			<p>{text.deleteWarning}</p>
			<form method="POST" action={toPublic('?/delete')}>
				<button class="button secondary" type="submit">{text.deleteConfirm}</button>
			</form>
		</details>
	{/if}

	<h2>{history.heading}</h2>
	<ol>
		{#each data.history as entry (entry.revisionNo)}
			<li>
				<h3>{numbered(history.version, entry.revisionNo)}: {entry.reason}</h3>
				<p class="hint">{entry.at}</p>
				{#if entry.changes.length === 0}
					<p>{history.noChanges}</p>
				{:else}
					<table>
						<caption class="visually-hidden">
							{numbered(history.caption, entry.revisionNo)}
						</caption>
						<thead>
							<tr>
								<th scope="col">{history.field}</th>
								<!-- The first version has nothing before it: the values get the room. -->
								{#if entry.revisionNo > 1}
									<th scope="col">{history.before}</th>
								{/if}
								<th scope="col">{history.after}</th>
							</tr>
						</thead>
						<tbody>
							{#each entry.changes as change (change.label)}
								<tr>
									<th scope="row">{change.label}</th>
									{#if entry.revisionNo > 1}
										<td>{change.before}</td>
									{/if}
									<td>{change.after}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
				{#if !data.deleted && entry.revisionNo !== data.latest}
					<details>
						<summary>
							{history.restore}
							<span class="visually-hidden">
								({numbered(history.version, entry.revisionNo)})
							</span>
						</summary>
						<p>{numbered(history.restoreWarning, entry.revisionNo)}</p>
						<form method="POST" action={toPublic('?/restore')}>
							<input type="hidden" name="revision" value={entry.revisionNo} />
							<input type="hidden" name="latest" value={data.latest} />
							<button class="button secondary" type="submit">
								{numbered(history.restoreConfirm, entry.revisionNo)}
							</button>
						</form>
					</details>
				{/if}
			</li>
		{/each}
	</ol>
</main>

<style>
	.back {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
	}

	h1,
	dd,
	th,
	td,
	.note {
		/* The history table has fixed columns, so this only breaks a word wider than its column. */
		overflow-wrap: anywhere;
	}

	h2 {
		margin: calc(var(--space) * 1.5) 0 0.5rem;
		font-size: 1.25rem;
	}

	h3 {
		margin: 0;
		font-size: 1rem;
	}

	dl {
		display: grid;
		grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
		gap: 0.25rem var(--space);
		margin: 0;
	}

	dt {
		color: var(--color-text-muted);
	}

	dd {
		margin: 0;
		white-space: pre-line;
	}

	/* Line breaks of a note are kept, on the page and in the history table. */
	.note,
	td {
		white-space: pre-wrap;
	}

	summary {
		min-height: var(--tap-target);
		padding: 0.5rem 0;
		color: var(--color-primary);
		font-weight: 600;
		cursor: pointer;
	}

	ol {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		margin-bottom: 0.75rem;
		padding: 0.75rem;
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
		background: var(--color-surface);
	}

	li p {
		margin: 0.25rem 0;
	}

	table {
		width: 100%;
		table-layout: fixed;
		border-collapse: collapse;
		font-size: 0.9rem;
	}

	th,
	td {
		padding: 0.25rem;
		border-bottom: 1px solid var(--color-text-muted);
		text-align: left;
		vertical-align: top;
	}

	/* Room for the longest field names on a phone; old and new value share the rest equally. */
	thead th:first-child {
		width: 40%;
	}

	tbody th {
		font-weight: 400;
	}
</style>
