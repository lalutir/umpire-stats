<!-- "There is a new version": the waiting service worker only takes over after this click. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { nl } from '$lib/i18n/nl';
	import { activateUpdate, registerServiceWorker } from '$lib/pwa/register';

	let waiting: ServiceWorker | null = $state(null);
	let online = $state(true);

	onMount(() => {
		online = navigator.onLine;
		void registerServiceWorker((worker) => (waiting = worker));
	});
</script>

<svelte:window ononline={() => (online = true)} onoffline={() => (online = false)} />

<div aria-live="polite">
	{#if waiting}
		<div class="update page-column">
			<p>{online ? nl.offline.update : `${nl.offline.update} ${nl.offline.updateOffline}`}</p>
			<button
				class="button"
				type="button"
				disabled={!online}
				onclick={() => waiting && activateUpdate(waiting)}
			>
				{nl.offline.updateNow}
			</button>
		</div>
	{/if}
</div>

<style>
	.update {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.5rem var(--space);
		border: 2px solid var(--color-primary);
		border-radius: 0.5rem;
		background: var(--color-surface);
	}

	p {
		margin: 0;
		font-weight: 600;
	}
</style>
