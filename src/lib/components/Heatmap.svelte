<script lang="ts">
	import { resolve } from '$app/paths';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let {
		caption,
		cells,
		query
	}: {
		caption: string;
		/** cells[home][away]. */
		cells: number[][];
		query: (home: number, away: number) => string;
	} = $props();

	const max = $derived(Math.max(1, ...cells.flat()));
	// 0 for an empty cell, else 1 to 4. The count is printed too: colour never carries it alone.
	const heat = (count: number) => Math.ceil((count / max) * 4);
</script>

<!-- Focusable, so a wide table can be scrolled with the keyboard. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="scroll" role="region" aria-label={caption} tabindex="0">
	<table>
		<caption>{caption}</caption>
		<thead>
			<tr>
				<th scope="col">{nl.stats.scorelines.homeAway}</th>
				{#each cells, away (away)}
					<th scope="col">{away}</th>
				{/each}
			</tr>
		</thead>
		<tbody>
			{#each cells as row, home (home)}
				<tr>
					<th scope="row">{home}</th>
					{#each row as count, away (away)}
						<td class="heat-{heat(count)}">
							{#if count > 0}
								<a
									href={resolve(toPublic(`/matches?${query(home, away)}`) as '/')}
									aria-label={nl.stats.scorelines.cell
										.replace('{score}', `${home}-${away}`)
										.replace('{count}', String(count))}
								>
									{count}
								</a>
							{:else}
								{count}
							{/if}
						</td>
					{/each}
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	.scroll {
		overflow-x: auto;
		margin-bottom: var(--space);
	}

	table {
		border-collapse: collapse;
		background: var(--color-surface);
		font-size: 0.9rem;
	}

	caption {
		padding: 0.25rem 0;
		font-weight: 600;
		text-align: left;
	}

	th,
	td {
		min-width: var(--tap-target);
		height: var(--tap-target);
		padding: 0;
		border: 1px solid var(--color-text-muted);
		text-align: center;
	}

	a {
		display: flex;
		align-items: center;
		justify-content: center;
		min-width: var(--tap-target);
		min-height: var(--tap-target);
		color: inherit;
		font-weight: 700;
	}

	/* A white ring inside the focus outline, so it shows next to a dark cell too. */
	a:focus-visible {
		box-shadow: 0 0 0 2px #ffffff;
	}

	.heat-0 {
		color: var(--color-text-muted);
	}

	.heat-1 {
		background: var(--color-tint-active);
	}

	.heat-2 {
		background: #a9ceb7;
	}

	.heat-3 {
		background: #2f6b47;
		color: #ffffff;
	}

	.heat-4 {
		background: var(--color-primary-hover);
		color: #ffffff;
	}
</style>
