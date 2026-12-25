<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import FeedbackQuote from '$lib/components/FeedbackQuote.svelte';
	import FeedbackSummary from '$lib/components/FeedbackSummary.svelte';
	import { DISCIPLINES } from '$lib/enums';
	import { nl } from '$lib/i18n/nl';
	import { publicName, publicValue, toPublic } from '$lib/urls';

	let { data, form } = $props();

	const text = nl.feedback;
</script>

<svelte:head>
	<title>{text.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{text.heading}</h1>
	{#if form?.problem}
		<ErrorSummary problems={[{ text: text.errors[form.problem] }]} />
	{:else if data.done}
		<p class="notice" role="status">{text.done.undeleted}</p>
	{/if}

	{#if data.deleted}
		<p><a class="back" href={resolve(toPublic('/feedback') as '/')}>{text.back}</a></p>
		<h2>{text.deletedHeading}</h2>
		{#if data.entries.length === 0}
			<p>{text.deletedEmpty}</p>
		{/if}
		<ul>
			{#each data.entries as entry (entry.id)}
				<li>
					<FeedbackQuote {entry} />
					<form method="POST" action={toPublic('?/undelete')}>
						<input type="hidden" name="id" value={entry.id} />
						<button class="button secondary" type="submit">
							{text.undelete}
							<span class="visually-hidden">({text.types[entry.type]}, {entry.date})</span>
						</button>
					</form>
				</li>
			{/each}
		</ul>
	{:else}
		<p>
			<a class="button block" href={resolve(toPublic('/feedback/new') as '/')}>{text.newLink}</a>
		</p>
		<!-- Rebuilt for every address. -->
		{#key page.url.search}
			<details open={page.url.search !== ''}>
				<summary>{text.filters}</summary>
				<form method="GET">
					<div class="field">
						<label for="season">{text.season}</label>
						<select id="season" name={publicName('season')}>
							{#each data.seasons as season (season.value)}
								<option value={season.value} selected={season.value === data.filter.season}>
									{season.label}
								</option>
							{/each}
						</select>
					</div>
					<div class="field">
						<label for="from">{text.from}</label>
						<input type="date" id="from" name={publicName('from')} value={data.filter.from} />
					</div>
					<div class="field">
						<label for="to">{text.to}</label>
						<input type="date" id="to" name={publicName('to')} value={data.filter.to} />
						<p class="hint">{text.rangeHint}</p>
					</div>
					<div class="field">
						<label for="discipline">{text.discipline}</label>
						<select id="discipline" name={publicName('discipline')}>
							<option value="">{text.all}</option>
							{#each DISCIPLINES as value (value)}
								<option
									value={publicValue('discipline', value)}
									selected={value === data.filter.discipline}
								>
									{nl.matches.disciplines[value]}
								</option>
							{/each}
						</select>
					</div>
					<button class="button" type="submit">{text.apply}</button>
					<a class="button secondary" href={resolve(toPublic('/feedback') as '/')}>{text.clear}</a>
				</form>
			</details>
		{/key}
		{#if data.rangeError}
			<p class="notice" role="alert">{text.rangeError}</p>
		{/if}

		<FeedbackSummary
			summary={data.summary}
			labels={data.labels}
			periodLabel={data.periodLabel}
			previousLabel={data.previousLabel}
		/>

		<section aria-labelledby="own">
			<h2 id="own">{text.own}</h2>
			<p class="hint">{text.ownHint}</p>
			{#if data.entries.length === 0}
				<p>{text.empty}</p>
			{/if}
			<ul>
				{#each data.entries as entry (entry.id)}
					<li><FeedbackQuote {entry} /></li>
				{/each}
			</ul>
			<p>
				<a class="back" href={resolve(toPublic('/feedback?deleted=1') as '/')}>
					{text.showDeleted}
				</a>
			</p>
		</section>
	{/if}
</main>

<style>
	summary {
		min-height: var(--tap-target);
		padding: 0.5rem 0;
		font-weight: 600;
		cursor: pointer;
	}

	input[type='date'] {
		width: 100%;
	}

	details {
		margin-bottom: var(--space);
	}

	section {
		margin-top: var(--space);
	}

	h2 {
		font-size: 1.25rem;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		margin-bottom: 0.75rem;
		padding: 0.75rem;
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
		background: var(--color-surface);
	}

	.back {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
	}
</style>
