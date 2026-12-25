<script lang="ts">
	import { resolve } from '$app/paths';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';
</script>

<svelte:head>
	<title>{nl.app.name}</title>
</svelte:head>

<main>
	<h1>{nl.home.heading}</h1>
	<p>{nl.home.status}</p>
	<p>{nl.home.intro}</p>
	<p>
		<a class="button block" href={resolve(toPublic('/matches/new') as '/')}>{nl.matches.newLink}</a>
	</p>
	<p class="note"><small>{nl.app.tagline}</small></p>
</main>

<style>
	/* The unofficial-project notice is secondary to the status text. */
	.note {
		margin-top: calc(var(--space) * 2);
		color: var(--color-text-muted);
	}
</style>
