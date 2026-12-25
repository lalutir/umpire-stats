<script lang="ts">
	import { resolve } from '$app/paths';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import FeedbackForm from '$lib/components/FeedbackForm.svelte';
	import { POINT_STATUSES } from '$lib/enums';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let { data, form } = $props();

	const text = nl.feedback;
	const messages: Record<string, string> = text.errors;
</script>

<svelte:head>
	<title>{text.detailTitle} - {nl.app.name}</title>
</svelte:head>

<main>
	<p><a class="back" href={resolve(toPublic('/feedback') as '/')}>{text.back}</a></p>
	<h1>{text.types[data.type]}, {data.date}</h1>

	{#if !form && data.done}
		<p class="notice" role="status">{text.done[data.done]}</p>
	{/if}

	<p>
		{text.froms[data.from]}{data.fromName ? `: ${data.fromName}` : ''}
		{#if data.item}· {nl.matches.items[data.item]}{/if}
	</p>
	<p class="written">{data.text}</p>
	{#if data.match}
		<p>
			<a class="back" href={resolve(toPublic(`/matches/${data.match.id}`) as '/')}>
				{data.match.label}
			</a>
		</p>
	{/if}

	{#if data.deleted}
		<!-- A refused write on a deleted entry: there is no edit form below to show it. -->
		{#if form?.errors?._form}
			<ErrorSummary problems={[{ text: messages[form.errors._form] }]} />
		{/if}
		<p class="notice">{text.deletedNotice}</p>
		<form method="POST" action={toPublic('?/undelete')}>
			<button class="button block" type="submit">{text.undelete}</button>
		</form>
	{:else}
		{#if data.type === 'tip'}
			<h2>{text.point}</h2>
			<form method="POST" action={toPublic('?/point')}>
				<div class="field">
					<label for="status">{text.pointStatus}</label>
					<select id="status" name="status">
						<option value="" selected={data.status === ''}>{text.noPoint}</option>
						{#each POINT_STATUSES as status (status)}
							<option value={status} selected={status === data.status}>
								{text.statuses[status]}
							</option>
						{/each}
					</select>
				</div>
				<button class="button secondary" type="submit">{text.savePoint}</button>
			</form>
		{/if}

		<h2>{text.editHeading}</h2>
		<FeedbackForm
			action="?/save"
			values={form?.values.date === undefined ? data.values : form.values}
			matches={data.matches}
			errors={form?.errors}
			hidden={{ revision: String(data.latest) }}
		/>

		<details>
			<summary>{text.delete}</summary>
			<p>{text.deleteWarning}</p>
			<form method="POST" action={toPublic('?/delete')}>
				<button class="button secondary" type="submit">{text.deleteConfirm}</button>
			</form>
		</details>
	{/if}

	<h2>{text.history}</h2>
	<ol>
		{#each data.history as entry (entry.revisionNo)}
			<li>
				<h3>{nl.history.version.replace('{number}', String(entry.revisionNo))}: {entry.reason}</h3>
				<p class="hint">{entry.at}</p>
				<dl>
					{#each entry.changes as change (change.label)}
						<dt>{change.label}</dt>
						<dd class="written">{change.value}</dd>
					{/each}
				</dl>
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

	h2 {
		margin: calc(var(--space) * 1.5) 0 0.5rem;
		font-size: 1.25rem;
	}

	h3 {
		margin: 0;
		font-size: 1rem;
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

	dt {
		color: var(--color-text-muted);
	}

	dd {
		margin: 0 0 0.25rem;
	}
</style>
