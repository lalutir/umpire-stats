<script lang="ts">
	import { nl } from '$lib/i18n/nl';

	// Jump links to the sections of a page with several statistics.
	let { items }: { items: { id: string; label: string }[] } = $props();
</script>

<nav aria-label={nl.stats.menu}>
	<ul>
		{#each items as item (item.id)}
			<li><a href="#{item.id}">{item.label}</a></li>
		{/each}
	</ul>
</nav>

<style>
	/* A wrapping row: stacked links would push the first statistic off a phone screen. */
	ul {
		display: flex;
		flex-wrap: wrap;
		column-gap: var(--space);
		margin: 0;
		padding: 0;
		list-style: none;
	}

	a {
		display: inline-flex;
		align-items: center;
		min-width: var(--tap-target);
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
	}
</style>
