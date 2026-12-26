<script lang="ts">
	import { resolve } from '$app/paths';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let { data, form } = $props();

	function cardsLinkText(count: number): string {
		if (count === 0) return nl.import.cardsLinkNone;
		return count === 1 ? nl.import.cardsLinkOne : fill(nl.import.cardsLinkMany, { count });
	}

	function filesText(count: number): string {
		return count === 1 ? nl.import.recent.filesOne : fill(nl.import.recent.filesMany, { count });
	}
</script>

<svelte:head>
	<title>{nl.import.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{nl.import.heading}</h1>
	<p>{nl.import.intro}</p>

	{#if form?.message}
		<ErrorSummary problems={[{ field: 'files', text: form.message }]} />
	{/if}

	<form method="POST" action={toPublic('?/upload')} enctype="multipart/form-data">
		<div class="field">
			<label for="files">{nl.import.upload.label}</label>
			<input
				id="files"
				name="files"
				type="file"
				accept="application/pdf,.pdf"
				multiple
				required
				aria-describedby="files-hint"
			/>
			<p id="files-hint" class="hint">{nl.import.upload.hint}</p>
		</div>
		<button class="button block" type="submit">{nl.import.upload.submit}</button>
	</form>

	<p>
		<a href={resolve(toPublic('/matches/cards-missing') as '/')}>{cardsLinkText(data.cardsMissing)}</a>
	</p>
	<p>
		<a href={resolve(toPublic('/import/excel') as '/')}>{nl.importExcel.linkFromImport}</a>
	</p>
	<p>
		<a href={resolve(toPublic('/import/refassist') as '/')}>{nl.importRefassist.linkFromImport}</a>
	</p>
	<p>
		<a href={resolve(toPublic('/import/report') as '/')}>{nl.importReport.linkFromImport}</a>
	</p>

	<section aria-labelledby="recent-heading">
		<h2 id="recent-heading">{nl.import.recent.heading}</h2>
		{#if data.runs.length === 0}
			<p>{nl.import.recent.none}</p>
		{:else}
			<ul class="runs">
				{#each data.runs as run (run.id)}
					<li>
						<p>
							<time datetime={run.startedAt}>{run.startedText}</time>
						</p>
						<p>{nl.import.status[run.status as keyof typeof nl.import.status]}</p>
						<p>{filesText(run.files)}</p>
						<a href={resolve(toPublic(`/import/${run.id}`) as '/')}>
							{nl.import.recent.open}
							<span class="visually-hidden">({run.startedText})</span>
						</a>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
</main>

<style>
	h2 {
		margin: calc(var(--space) * 2) 0 0.5rem;
		font-size: 1.25rem;
	}

	input[type='file'] {
		width: 100%;
		padding: 0.5rem;
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
		background: var(--color-surface);
		font: inherit;
	}

	.runs {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.runs li {
		margin-bottom: var(--space);
		padding: var(--space);
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
		background: var(--color-surface);
	}

	.runs p {
		margin: 0 0 0.25rem;
	}
</style>
