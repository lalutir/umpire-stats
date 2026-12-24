<script lang="ts">
	import { onMount } from 'svelte';
	import { nl } from '$lib/i18n/nl';

	interface Problem {
		/** Id of the field the message is about; the message then links to it. */
		field?: string;
		/** Id for the message itself, for a field's aria-describedby. */
		id?: string;
		text: string;
	}

	let { problems }: { problems: Problem[] } = $props();

	let box: HTMLDivElement | undefined = $state();

	// A plain form reloads the page after a failed submit: move focus to the summary so a screen
	// reader announces it and a keyboard user starts at the problem.
	onMount(() => box?.focus());
</script>

{#if problems.length > 0}
	<div class="error-summary" tabindex="-1" bind:this={box} role="alert">
		<h2>{nl.form.errorSummaryTitle}</h2>
		<ul>
			{#each problems as problem ((problem.field ?? '') + problem.text)}
				<li id={problem.id}>
					{#if problem.field}
						<a href={`#${problem.field}`}>{problem.text}</a>
					{:else}
						{problem.text}
					{/if}
				</li>
			{/each}
		</ul>
	</div>
{/if}
