<script lang="ts">
	import { resolve } from '$app/paths';
	import { toPublic } from '$lib/urls';

	// The matches counted behind one statement, folded away. `label` holds '{count}'.
	let { ids, labels, label }: { ids: string[]; labels: Record<string, string>; label: string } =
		$props();
</script>

{#if ids.length > 0}
	<details>
		<summary>{label.replace('{count}', String(ids.length))}</summary>
		<ul>
			{#each ids as id (id)}
				<li><a href={resolve(toPublic(`/matches/${id}`) as '/')}>{labels[id]}</a></li>
			{/each}
		</ul>
	</details>
{/if}

<style>
	summary {
		min-height: var(--tap-target);
		padding: 0.5rem 0;
		color: var(--color-primary);
		cursor: pointer;
	}

	ul {
		margin: 0;
		padding-left: 1.25rem;
	}

	a {
		display: inline-block;
		padding: 0.5rem 0;
		color: var(--color-primary);
		overflow-wrap: anywhere;
	}
</style>
