<script lang="ts">
	import { nl } from '$lib/i18n/nl';

	// Quotes, each under its source and date; no link and no match.
	let {
		heading,
		entries
	}: { heading: string; entries: { key: string; source: string; text: string }[] } = $props();
</script>

<h3>{heading}</h3>
{#if entries.length === 0}
	<p>{nl.feedback.none}</p>
{:else}
	<ul>
		{#each entries as entry (entry.key)}
			<li>
				<p>{entry.source}</p>
				<blockquote class="written">{entry.text}</blockquote>
			</li>
		{/each}
	</ul>
{/if}
