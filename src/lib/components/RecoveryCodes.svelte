<script lang="ts">
	import { nl } from '$lib/i18n/nl';

	let { codes }: { codes: readonly string[] } = $props();
</script>

<!-- Shown once, right after they are made (setup and settings). One tap selects the whole list,
     so all codes can be copied into a password manager in one go. -->
<ul class="codes" aria-label={nl.setup.recovery.listLabel}>
	{#each codes as code (code)}
		<li><code>{code}</code></li>
	{/each}
</ul>

<style>
	.codes {
		display: grid;
		grid-template-columns: repeat(2, 1fr);
		gap: 0.5rem;
		margin: var(--space) 0;
		padding: 0;
		list-style: none;
		-webkit-user-select: all;
		user-select: all;
	}

	.codes li {
		padding: 0.5rem;
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
		background: var(--color-surface);
		text-align: center;
		font-size: 1.05rem;
	}

	/* The browser default shrinks a lone monospace family; keep the size of the tile. */
	code {
		font-size: inherit;
	}
</style>
