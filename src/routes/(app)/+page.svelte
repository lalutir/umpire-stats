<script lang="ts">
	import { nl } from '$lib/i18n/nl';
</script>

<svelte:head>
	<title>{nl.app.name}</title>
</svelte:head>

<main>
	<h1>{nl.home.heading}</h1>
	<p>{nl.home.status}</p>
	<p>{nl.home.intro}</p>
	<p class="note"><small>{nl.app.tagline}</small></p>
</main>

<style>
	/* The unofficial-project notice is secondary to the status text. */
	.note {
		margin-top: calc(var(--space) * 2);
		color: var(--color-text-muted);
	}
</style>
