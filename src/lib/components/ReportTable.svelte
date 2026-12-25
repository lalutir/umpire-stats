<script lang="ts">
	// A table of the season report: every row, on screen and on paper. No sorting, links or
	// "show all", so what is printed is all there is.
	let {
		caption,
		columns,
		rows
	}: {
		caption: string;
		columns: string[];
		/** The first cell names its row. */
		rows: string[][];
	} = $props();
</script>

<!-- Focusable, so a wide table can be scrolled with the keyboard. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="scroll" role="region" aria-label={caption} tabindex="0">
	<table>
		<caption>{caption}</caption>
		<thead>
			<tr>
				{#each columns as column, index (index)}
					<th scope="col">{column}</th>
				{/each}
			</tr>
		</thead>
		<tbody>
			{#each rows as row, index (index)}
				<tr>
					{#each row as cell, column (column)}
						<svelte:element
							this={column === 0 ? 'th' : 'td'}
							scope={column === 0 ? 'row' : undefined}
						>
							{cell}
						</svelte:element>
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
		padding: 0.35rem 0.4rem;
		border-bottom: 1px solid var(--color-text-muted);
		text-align: left;
		vertical-align: top;
		/* Words stay whole: on a phone a wide table scrolls instead. */
		overflow-wrap: break-word;
	}

	tbody th {
		font-weight: 400;
	}

	@media print {
		.scroll {
			overflow: visible;
		}

		th,
		td {
			padding: 0.15rem 0.25rem;
		}
	}
</style>
