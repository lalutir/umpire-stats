<script lang="ts">
	import { resolve } from '$app/paths';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	// One typed entry with its date, who it came from and its match.
	let {
		entry
	}: {
		entry: {
			id: string;
			date: string;
			from: keyof typeof nl.feedback.froms;
			fromName: string | null;
			type: keyof typeof nl.feedback.types;
			item: keyof typeof nl.matches.items | null;
			status: keyof typeof nl.feedback.statuses | null;
			text: string;
			match: { id: string; label: string } | null;
		};
	} = $props();

	const text = nl.feedback;
</script>

<p class="source">
	<a href={resolve(toPublic(`/feedback/${entry.id}`) as '/')}>
		{text.types[entry.type]}, {entry.date}
	</a>
	· {text.froms[entry.from]}{entry.fromName ? `: ${entry.fromName}` : ''}
	{#if entry.item}· {nl.matches.items[entry.item]}{/if}
	{#if entry.status}· {text.point}: {text.statuses[entry.status]}{/if}
</p>
<blockquote class="written">{entry.text}</blockquote>
{#if entry.match}
	<p class="source">
		<a href={resolve(toPublic(`/matches/${entry.match.id}`) as '/')}>{entry.match.label}</a>
	</p>
{/if}

<style>
	.source {
		margin: 0.25rem 0;
		color: var(--color-text-muted);
		overflow-wrap: anywhere;
	}

	a {
		display: inline-block;
		padding: 0.25rem 0;
		color: var(--color-primary);
		font-weight: 600;
	}

	blockquote {
		margin: 0;
		padding-left: 0.75rem;
		border-left: 3px solid var(--color-primary);
	}
</style>
