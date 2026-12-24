<script lang="ts">
	import { resolve } from '$app/paths';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let { data } = $props();
</script>

<svelte:head>
	<title>{nl.dataExport.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{nl.dataExport.heading}</h1>
	{#if data.failed}
		<p class="error-summary" role="alert">{nl.dataExport.failed}</p>
	{/if}
	<p>{nl.dataExport.intro}</p>
	<ul>
		{#each nl.dataExport.contents as line (line)}
			<li>{line}</li>
		{/each}
	</ul>
	<p>{nl.dataExport.secrets}</p>
	<p><strong>{nl.dataExport.personal}</strong></p>
	<!-- A native POST: the answer is an attachment, so the page stays. -->
	<form method="POST" action={resolve(toPublic('/export/download') as '/')}>
		<button class="button block" type="submit">{nl.dataExport.submit}</button>
		<p class="hint">{nl.dataExport.wait}</p>
	</form>
	<p><a class="back" href={resolve(toPublic('/settings') as '/')}>{nl.dataExport.back}</a></p>
</main>

<style>
	/* The button's hint sits right under it. */
	.hint {
		margin-top: 0.5rem;
	}

	.back {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
	}
</style>
