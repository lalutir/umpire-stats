<script lang="ts">
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import ManageNav from '$lib/components/ManageNav.svelte';
	import SelectField from '$lib/components/SelectField.svelte';
	import { problemsOf } from '$lib/competition-form';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import type { MergeItem, MergePreview } from '$lib/server/db/merge';
	import { ANCHOR, publicName, toPublic } from '$lib/urls';

	// The teams and venues pages: the names, and merging a duplicate in two steps (choose, confirm).
	let {
		kind,
		data,
		refused
	}: {
		kind: 'teams' | 'venues';
		data: {
			items: MergeItem[];
			chosen: { source: string; target: string };
			preview: MergePreview | null;
			problem: { field: string; code: string } | null;
			done: number | null;
		};
		/** Error codes of a refused confirmation. */
		refused: Record<string, string> | undefined;
	} = $props();

	const text = nl.manage.merge;
	const own = $derived(text[kind]);
	const codes = $derived<Record<string, string>>(
		refused ?? (data.problem ? { [data.problem.field]: data.problem.code } : {})
	);
	const problems = $derived(problemsOf(codes));
	const choices = $derived(
		data.items.map((item) => ({
			value: item.id,
			label: `${item.name} (${item.matches})`
		}))
	);
	const action = $derived(
		toPublic(`?/merge&source=${data.chosen.source}&target=${data.chosen.target}`)
	);
</script>

<svelte:head>
	<title>{own.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{own.title}</h1>
	<ManageNav />
	<p>{own.intro}</p>

	{#if problems.length > 0}
		{#key refused}<ErrorSummary {problems} />{/key}
	{:else if data.done !== null}
		<p class="notice" role="status">{fill(text.done, { count: data.done })}</p>
	{/if}

	{#if data.items.length === 0}
		<p>{own.none}</p>
	{:else}
		<form method="GET" action="#{ANCHOR.confirm}">
			<h2>{text.heading}</h2>
			<SelectField
				id="source"
				name={publicName('source')}
				label={text.source}
				{choices}
				value={data.chosen.source}
				empty={nl.manage.choose}
				error={codes.source}
			/>
			<SelectField
				id="target"
				name={publicName('target')}
				label={text.target}
				{choices}
				value={data.chosen.target}
				empty={nl.manage.choose}
				error={codes.target}
			/>
			<button class="button secondary block" type="submit">{text.preview}</button>
		</form>

		{#if data.preview}
			<section aria-labelledby={ANCHOR.confirm}>
				<h2 id={ANCHOR.confirm}>{text.previewHeading}</h2>
				<p>
					<strong>
						{fill(text.summary, {
							source: data.preview.source.name,
							target: data.preview.target.name
						})}
					</strong>
				</p>
				<p>{fill(text.count, { count: data.preview.count })}</p>
				<p>{text.warning}</p>
				<form method="POST" {action}>
					<input type="hidden" name="source" value={data.preview.source.id} />
					<input type="hidden" name="target" value={data.preview.target.id} />
					<input type="hidden" name="count" value={data.preview.count} />
					<button class="button block" type="submit">{text.confirm}</button>
				</form>
			</section>
		{/if}

		<h2>{text.list}</h2>
		<ul>
			{#each data.items as item (item.id)}
				<li>
					<strong>{item.name}</strong>
					<span class="line">{fill(text.matches, { count: item.matches })}</span>
					{#if item.aliases.length > 0}
						<span class="line">{fill(text.aliases, { aliases: item.aliases.join(', ') })}</span>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</main>

<style>
	h2 {
		margin: calc(var(--space) * 1.5) 0 0.5rem;
		font-size: 1.25rem;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		padding: 0.5rem 0;
		border-bottom: 1px solid var(--color-text-muted);
		overflow-wrap: anywhere;
	}

	.line {
		display: block;
		color: var(--color-text-muted);
	}
</style>
