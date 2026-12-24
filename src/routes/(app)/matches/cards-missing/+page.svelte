<script lang="ts">
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import { publicName, toPublic } from '$lib/urls';

	let { data, form } = $props();

	const remainingText = $derived(
		data.matches.length < data.total
			? fill(nl.cards.remainingPartial, { shown: data.matches.length, total: data.total })
			: data.total === 1
				? nl.cards.remainingOne
				: fill(nl.cards.remainingMany, { total: data.total })
	);

	function title(item: (typeof data.matches)[number]): string {
		const teams = item.home && item.away ? `${item.home} – ${item.away}` : nl.cards.unknownTeams;
		return item.whenText ? `${item.whenText} · ${teams}` : teams;
	}
</script>

<svelte:head>
	<title>{nl.cards.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{nl.cards.heading}</h1>
	<p>{nl.cards.intro}</p>

	{#if form?.message}
		<ErrorSummary problems={[{ text: form.message }]} />
	{:else if form && 'saved' in form && form.saved}
		<p class="status" role="status">{nl.cards.saved}</p>
	{/if}

	{#if data.matches.length === 0}
		<p>{nl.cards.empty}</p>
	{:else}
		<p>{remainingText}</p>
		<ul class="list">
			{#each data.matches as item (item.id)}
				<li>
					<h2>{title(item)}</h2>
					<form method="POST" action={toPublic('?/save')}>
						<input type="hidden" name="matchId" value={item.id} />
						<div class="counts">
							<div class="field">
								<label for={`green-${item.id}`}>
									{nl.cards.green}<span class="visually-hidden"> ({title(item)})</span>
								</label>
								<input
									id={`green-${item.id}`}
									name="green"
									type="number"
									inputmode="numeric"
									min="0"
									max="50"
									step="1"
									required
									value={item.green ?? ''}
								/>
							</div>
							<div class="field">
								<label for={`yellow-${item.id}`}>
									{nl.cards.yellow}<span class="visually-hidden"> ({title(item)})</span>
								</label>
								<input
									id={`yellow-${item.id}`}
									name="yellow"
									type="number"
									inputmode="numeric"
									min="0"
									max="50"
									step="1"
									required
									value={item.yellow ?? ''}
								/>
							</div>
							<div class="field">
								<label for={`red-${item.id}`}>
									{nl.cards.red}<span class="visually-hidden"> ({title(item)})</span>
								</label>
								<input
									id={`red-${item.id}`}
									name="red"
									type="number"
									inputmode="numeric"
									min="0"
									max="50"
									step="1"
									required
									value={item.red ?? ''}
								/>
							</div>
						</div>
						<div class="buttons">
							<button class="button" type="submit">
								{nl.cards.save}<span class="visually-hidden"> ({title(item)})</span>
							</button>
							<button
								class="button secondary"
								type="submit"
								formaction={toPublic('?/none')}
								formnovalidate
							>
								{nl.cards.none}<span class="visually-hidden"> ({title(item)})</span>
							</button>
						</div>
					</form>
				</li>
			{/each}
		</ul>

		{#if data.lastPage > 1}
			<form class="pages" method="GET">
				{#if data.page > 1}
					<button
						class="button secondary"
						type="submit"
						name={publicName('page')}
						value={data.page - 1}
					>
						{nl.cards.previous}
					</button>
				{/if}
				{#if data.page < data.lastPage}
					<button
						class="button secondary"
						type="submit"
						name={publicName('page')}
						value={data.page + 1}
					>
						{nl.cards.next}
					</button>
				{/if}
			</form>
		{/if}
	{/if}
</main>

<style>
	.list {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.list li {
		margin-bottom: var(--space);
		padding: var(--space);
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
		background: var(--color-surface);
	}

	h2 {
		margin: 0 0 0.5rem;
		font-size: 1.05rem;
		overflow-wrap: anywhere;
	}

	.counts {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 0.5rem;
	}

	.buttons {
		display: grid;
		gap: 0.5rem;
	}

	.status {
		padding: 0.5rem var(--space);
		border: 2px solid var(--color-primary);
		border-radius: 0.5rem;
		background: var(--color-surface);
	}

	.pages {
		display: flex;
		justify-content: space-between;
		gap: var(--space);
	}
</style>
