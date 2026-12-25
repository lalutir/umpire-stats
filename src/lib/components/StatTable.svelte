<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { nl } from '$lib/i18n/nl';
	import type { Cell, Row } from './stats/cells';
	import { toPublic } from '$lib/urls';

	let {
		caption,
		columns,
		rows,
		header = 0
	}: {
		caption: string;
		columns: string[];
		rows: Row[];
		/** The column that names the row. */
		header?: number;
	} = $props();

	const SHOWN = 10;
	let order = $state<{ column: number; descending: boolean } | null>(null);
	let expanded = $state(false);
	// Without JavaScript there are no buttons and every row is shown.
	let ready = $state(false);
	onMount(() => {
		ready = true;
	});

	function compare(a: Cell, b: Cell, descending: boolean): number {
		if (a.sort === null || b.sort === null) {
			return Number(a.sort === null) - Number(b.sort === null);
		}
		const result =
			typeof a.sort === 'number' && typeof b.sort === 'number'
				? a.sort - b.sort
				: String(a.sort).localeCompare(String(b.sort), 'nl', { numeric: true });
		return descending ? -result : result;
	}

	const sorted = $derived.by(() => {
		if (!order) return rows;
		const { column, descending } = order;
		return [...rows].sort((a, b) => compare(a.cells[column], b.cells[column], descending));
	});

	function sortBy(column: number) {
		order = { column, descending: order?.column === column && !order.descending };
	}
</script>

<!-- Focusable, so a wide table can be scrolled with the keyboard. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="scroll" role="region" aria-label={caption} tabindex="0">
	<table>
		<caption>{caption}</caption>
		<thead>
			<tr>
				{#each columns as label, column (column)}
					<th
						scope="col"
						aria-sort={order?.column === column
							? order.descending
								? 'descending'
								: 'ascending'
							: undefined}
					>
						{#if ready}
							<button type="button" onclick={() => sortBy(column)}>
								<!-- The arrow stays on the line of the last word. -->
								{`${label}\u00a0`}<span aria-hidden="true">
									{order?.column === column ? (order.descending ? '▼' : '▲') : '↕'}
								</span>
							</button>
						{:else}
							{label}
						{/if}
					</th>
				{/each}
			</tr>
		</thead>
		<tbody>
			{#each sorted as row, index (row.key)}
				<tr class:extra={ready && !expanded && index >= SHOWN}>
					{#each row.cells as cell, column (column)}
						<svelte:element
							this={column === header ? 'th' : 'td'}
							scope={column === header ? 'row' : undefined}
						>
							{#if cell.colleague !== undefined}
								<a
									href={resolve(
										toPublic(
											`/stats/colleagues/${cell.colleague.id}?${cell.colleague.query}`
										) as '/'
									)}
								>
									{cell.text}
								</a>
							{:else if cell.query !== undefined}
								<a href={resolve(toPublic(`/matches?${cell.query}`) as '/')}>{cell.text}</a>
							{:else if cell.matchId !== undefined}
								<a href={resolve(toPublic(`/matches/${cell.matchId}`) as '/')}>{cell.text}</a>
							{:else}
								{cell.text}
							{/if}
						</svelte:element>
					{/each}
				</tr>
			{/each}
		</tbody>
	</table>
</div>
{#if ready && rows.length > SHOWN}
	<button
		class="button secondary more"
		type="button"
		aria-expanded={expanded}
		onclick={() => (expanded = !expanded)}
	>
		{expanded ? nl.stats.showLess : nl.stats.showAll.replace('{count}', String(rows.length))}
	</button>
{/if}

<style>
	.scroll {
		overflow-x: auto;
		margin-bottom: var(--space);
	}

	table {
		width: 100%;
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
		padding: 0 0.4rem;
		border-bottom: 1px solid var(--color-text-muted);
		text-align: left;
		vertical-align: middle;
	}

	tbody th {
		min-width: 10rem;
		font-weight: 400;
		overflow-wrap: anywhere;
	}

	thead button {
		padding: 0;
		border: 0;
		background: none;
		color: var(--color-text);
		font: inherit;
		font-weight: 600;
		text-align: left;
		cursor: pointer;
	}

	@media (hover: hover) {
		thead button:hover {
			text-decoration: underline;
		}
	}

	td a,
	tbody th a {
		display: inline-flex;
		align-items: center;
		min-width: var(--tap-target);
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
	}

	tbody td {
		height: var(--tap-target);
		white-space: nowrap;
	}

	.more {
		margin-bottom: var(--space);
	}

	@media (min-width: 40rem) {
		.more {
			display: none;
		}
	}

	@media (max-width: 39.99rem) {
		.extra {
			display: none;
		}
	}
</style>
