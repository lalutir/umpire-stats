<script lang="ts">
	// A picture of numbers that a table next to it holds too, so it is hidden from screen readers.
	// Bar lengths are SVG attributes: the security policy allows no inline styles.
	// Only the first 10 bars are drawn, and it says so when there are more.
	import { nl } from '$lib/i18n/nl';

	let {
		bars,
		max
	}: {
		bars: { key: string; label: string; value: number; text: string }[];
		/** The value of a full bar; the largest value by default. */
		max?: number;
	} = $props();

	const SHOWN = 10;
	const shown = $derived(bars.slice(0, SHOWN));
	const full = $derived(max ?? Math.max(1, ...shown.map((bar) => bar.value)));
</script>

<div class="chart" aria-hidden="true">
	{#each shown as bar (bar.key)}
		<div class="line">
			<span>{bar.label}</span>
			<span class="value">{bar.text}</span>
		</div>
		<svg width="100%" height="10" focusable="false">
			<rect class="track" width="100%" height="10" />
			<rect class="bar" width="{(bar.value / full) * 100}%" height="10" />
		</svg>
	{/each}
</div>
{#if bars.length > SHOWN}
	<p class="hint">{nl.stats.chartTop}</p>
{/if}

<style>
	.chart {
		margin-bottom: var(--space);
		font-size: 0.9rem;
	}

	.line {
		display: flex;
		justify-content: space-between;
		gap: var(--space);
		overflow-wrap: anywhere;
	}

	.value {
		white-space: nowrap;
	}

	svg {
		display: block;
		margin-bottom: 0.5rem;
	}

	.track {
		fill: var(--color-tint);
	}

	.bar {
		fill: var(--color-primary);
	}
</style>
