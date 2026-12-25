<script lang="ts">
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import type { EventSuggestion } from '$lib/server/import/types';

	// The proposed tournament of one match in a preview. What is selected here is what is posted.
	let {
		suggestion,
		match,
		named = false
	}: {
		suggestion: EventSuggestion;
		/** What the match is called on this page. */
		match: string;
		/** Shows the name field: once per proposed tournament. */
		named?: boolean;
	} = $props();

	const text = nl.tournaments.suggestion;
	const why = $derived(suggestion.signals.map((signal) => text.signals[signal]).join(', '));
</script>

<div class="field">
	<label for={`event-${suggestion.ref}`}>{fill(text.choiceOf, { match })}</label>
	<select
		id={`event-${suggestion.ref}`}
		name={`event.${suggestion.ref}`}
		aria-describedby={`event-${suggestion.ref}-why`}
	>
		<option value="none" selected={suggestion.value === 'none'}>{text.none}</option>
		<option value="new" selected={suggestion.value === 'new'}>
			{fill(text.create, { name: suggestion.name })}
		</option>
		{#each suggestion.choices as choice (choice.id)}
			<option value={choice.id} selected={suggestion.value === choice.id}>{choice.name}</option>
		{/each}
	</select>
	<p class="hint" id={`event-${suggestion.ref}-why`}>{fill(text.why, { signals: why })}</p>
</div>
{#if named}
	<div class="field">
		<label for={`ename-${suggestion.proposalRef}`}>{text.name}</label>
		<input
			id={`ename-${suggestion.proposalRef}`}
			name={`ename.${suggestion.proposalRef}`}
			type="text"
			maxlength="120"
			autocomplete="off"
			value={suggestion.name}
			aria-describedby={`ename-${suggestion.proposalRef}-hint`}
		/>
		<p class="hint" id={`ename-${suggestion.proposalRef}-hint`}>{text.nameHint}</p>
	</div>
{/if}
