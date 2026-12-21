<script lang="ts">
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';

	// The names of an import that look like an existing person or team: one radio group per printed
	// name, named name.<ref> (see decisions.ts). Shared by the PDF and the Excel run pages. Only
	// names with something to choose are passed in; the default is a new person or team.
	interface NameChoice {
		refId: string;
		kind: 'person' | 'team';
		printed: string;
		candidates: Array<{ id: string; displayName: string; percent: number }>;
		/** The id of the chosen candidate; 'new' or null for a new person or team (the default). */
		choice: string | null;
	}

	let { names }: { names: NameChoice[] } = $props();
</script>

{#if names.length > 0}
	<section aria-labelledby="names-heading">
		<h2 id="names-heading">{nl.import.names.heading}</h2>
		<p>{nl.import.names.intro}</p>
		{#each names as name (name.refId)}
			<fieldset>
				<legend>
					{fill(nl.import.names.legend, {
						kind: name.kind === 'person' ? nl.import.names.person : nl.import.names.team,
						printed: name.printed
					})}
				</legend>
				<label class="choice">
					<input
						type="radio"
						name={`name.${name.refId}`}
						value="new"
						checked={!name.choice || name.choice === 'new'}
					/>
					<span>{nl.import.names.newOne}</span>
				</label>
				{#each name.candidates as candidate (candidate.id)}
					<label class="choice">
						<input
							type="radio"
							name={`name.${name.refId}`}
							value={candidate.id}
							checked={name.choice === candidate.id}
						/>
						<span>
							{fill(nl.import.names.candidate, {
								name: candidate.displayName,
								percent: candidate.percent
							})}
						</span>
					</label>
				{/each}
			</fieldset>
		{/each}
	</section>
{/if}

<style>
	h2 {
		margin: calc(var(--space) * 2) 0 0.5rem;
		font-size: 1.25rem;
	}

	fieldset {
		margin: 0 0 var(--space);
		padding: 0.5rem var(--space);
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
	}

	legend {
		padding: 0 0.25rem;
		font-weight: 600;
	}

	.choice {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		min-height: var(--tap-target);
	}

	.choice input {
		flex: none;
		width: 1.5rem;
		height: 1.5rem;
		accent-color: var(--color-primary);
	}
</style>
