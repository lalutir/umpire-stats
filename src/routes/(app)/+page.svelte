<script lang="ts">
	import { resolve } from '$app/paths';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let { data } = $props();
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
	{#if data.points.length > 0}
		<h2>{nl.home.points}</h2>
		<ul>
			{#each data.points as point (point.id)}
				<li>
					<a href={resolve(toPublic(`/feedback/${point.id}`) as '/')}>
						<span class="status">{nl.feedback.statuses[point.status]}</span>
						<span class="written">{point.text}</span>
					</a>
				</li>
			{/each}
		</ul>
	{/if}
	<p class="note"><small>{nl.app.tagline}</small></p>
</main>

<style>
	h2 {
		margin: calc(var(--space) * 1.5) 0 0.5rem;
		font-size: 1.25rem;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li a {
		display: block;
		min-height: var(--tap-target);
		margin-bottom: 0.5rem;
		padding: 0.5rem 0.75rem;
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
		background: var(--color-surface);
		color: var(--color-text);
		text-decoration: none;
	}

	.status {
		display: block;
		color: var(--color-primary);
		font-weight: 600;
	}

	/* The unofficial-project notice is secondary to the status text. */
	.note {
		margin-top: calc(var(--space) * 2);
		color: var(--color-text-muted);
	}
</style>
