<script lang="ts">
	import { resolve } from '$app/paths';
	import { nl } from '$lib/i18n/nl';

	let { data } = $props();

	const localDate = (date: string) => date.split('-').reverse().join('-');

	function title(item: (typeof data.matches)[number]): string {
		return item.home || item.away
			? `${item.home ?? '?'} – ${item.away ?? '?'}`
			: nl.matches.unknownTeams;
	}
</script>

<svelte:head>
	<title>{nl.matches.listTitle} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{nl.matches.listHeading}</h1>

	{#if data.saved}
		<p class="notice" role="status">
			{nl.matches.saved}
			<a href={resolve(`/matches/${data.saved}/edit`)}>{nl.matches.savedLink}</a>
		</p>
	{/if}

	<p><a class="button block" href={resolve('/matches/new')}>{nl.matches.newLink}</a></p>

	{#if data.matches.length === 0}
		<p>{nl.matches.empty}</p>
	{:else}
		<p>{nl.matches.listIntro}</p>
		<ul>
			{#each data.matches as item (item.id)}
				<li>
					<a href={resolve(`/matches/${item.id}/edit`)}>
						<strong>{title(item)}</strong>
						<span>
							{item.date ? localDate(item.date) : nl.matches.noDate} · {nl.matches.statuses[
								item.status
							]}
						</span>
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</main>

<style>
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li a {
		display: flex;
		flex-direction: column;
		min-height: var(--tap-target);
		margin-bottom: 0.5rem;
		padding: 0.5rem 0.75rem;
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
		background: var(--color-surface);
		color: var(--color-text);
		text-decoration: none;
		overflow-wrap: anywhere;
	}

	@media (hover: hover) {
		li a:hover {
			border-color: var(--color-primary);
			background: var(--color-tint);
		}
	}

	li a:active {
		border-color: var(--color-primary);
		background: var(--color-tint-active);
	}
</style>
