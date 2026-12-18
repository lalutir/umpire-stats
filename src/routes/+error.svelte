<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { nl } from '$lib/i18n/nl';

	// Only the status picks the text. `page.error.message` is never shown: it is English for
	// framework errors and may carry internals for unexpected ones.
	const copy = $derived(page.status === 404 ? nl.error.notFound : nl.error.generic);
</script>

<svelte:head>
	<title>{copy.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{copy.title}</h1>
	<p>{copy.body}</p>
	<p><a class="home" href={resolve('/')}>{nl.error.backHome}</a></p>
</main>

<style>
	.home {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
	}
</style>
