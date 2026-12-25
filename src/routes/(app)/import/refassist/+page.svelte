<script lang="ts">
	import { resolve } from '$app/paths';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let { data, form } = $props();

	const text = nl.importRefassist;
</script>

<svelte:head>
	<title>{text.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<p><a href={resolve(toPublic('/import') as '/')}>{nl.import.run.back}</a></p>
	<h1>{text.heading}</h1>
	<p>{text.intro}</p>

	{#if form?.message}
		<ErrorSummary problems={[{ field: 'file', text: form.message }]} />
	{/if}

	<form method="POST" action={toPublic('?/upload')} enctype="multipart/form-data">
		<div class="field">
			<label for="file">{text.upload.label}</label>
			<input
				id="file"
				name="file"
				type="file"
				accept=".htm,.html,text/html"
				required
				aria-describedby="file-hint"
			/>
			<p id="file-hint" class="hint">{fill(text.upload.hint, { mb: data.maxMb })}</p>
		</div>
		<button class="button block" type="submit">{text.upload.submit}</button>
	</form>

	<section aria-labelledby="recent-heading">
		<h2 id="recent-heading">{text.recent.heading}</h2>
		{#if data.runs.length === 0}
			<p>{text.recent.none}</p>
		{:else}
			<ul class="runs">
				{#each data.runs as run (run.id)}
					<li>
						<p><time datetime={run.startedAt}>{run.startedText}</time></p>
						{#if run.filename}<p class="name">{run.filename}</p>{/if}
						<p>{nl.import.status[run.status as keyof typeof nl.import.status]}</p>
						<p>{fill(text.recent.cards, { count: run.cards })}</p>
						<a href={resolve(toPublic(`/import/refassist/${run.id}`) as '/')}>
							{text.recent.open}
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

	.name {
		overflow-wrap: anywhere;
		font-weight: 600;
	}
</style>
