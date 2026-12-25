<script lang="ts">
	import { resolve } from '$app/paths';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let { data } = $props();

	const text = nl.verify;
	const numberFormat = new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 3 });

	function numberText(value: number | null): string {
		return value === null ? text.empty : numberFormat.format(value);
	}

	const statusText = (status: string) => (text.status as Record<string, string>)[status] ?? status;
	const metricText = (metric: string) => (text.metrics as Record<string, string>)[metric] ?? metric;
	const scopeText = (scope: string) => (text.scope as Record<string, string>)[scope] ?? scope;

	const exceptions = $derived({
		range:
			data.report?.scopes.some((scope) =>
				scope.checks.some((check) => check.status === 'known_exception')
			) ?? false,
		blank: data.report?.notes.some((note) => note.code === 'blank_partner') ?? false,
		weighting: data.report?.notes.filter((note) => note.code === 'tournament_weighting') ?? []
	});
</script>

<svelte:head>
	<title>{text.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<p><a href={resolve(toPublic(`/import/excel/${data.runId}`) as '/')}>{text.back}</a></p>
	<h1>{text.heading}</h1>

	{#if !data.report}
		<p class="status" role="status">{text.notApplied}</p>
	{:else}
		{@const report = data.report}
		<p>{text.intro}</p>

		<section aria-labelledby="summary-heading">
			<h2 id="summary-heading">{text.summaryHeading}</h2>
			<dl class="totals">
				{#each Object.entries(report.summary) as [status, count] (status)}
					<div>
						<dt>{statusText(status)}</dt>
						<dd>{count}</dd>
					</div>
				{/each}
			</dl>
		</section>

		{#each report.scopes as scope (scope.scope)}
			<section aria-labelledby={`scope-${scope.scope}`}>
				<h2 id={`scope-${scope.scope}`}>{scopeText(scope.scope)}</h2>
				<p>{fill(text.matches, { count: scope.matches })}</p>
				{#if !scope.totalsFound}
					<p class="status" role="status">{text.noTotals}</p>
				{/if}

				<!-- Lists, not tables: four columns with long Dutch words do not fit a phone. -->
				<ul class="plain" aria-label={`${text.checksCaption} (${scopeText(scope.scope)})`}>
					{#each scope.checks as check (check.metric)}
						<li class="item" data-status={check.status}>
							<p class="title">{metricText(check.metric)}</p>
							<dl class="facts">
								<div>
									<dt>{text.columns.sheet}</dt>
									<dd>{numberText(check.sheet)}</dd>
								</div>
								<div>
									<dt>{text.columns.computed}</dt>
									<dd>{numberText(check.computed)}</dd>
								</div>
								<div>
									<dt>{text.columns.status}</dt>
									<dd>
										<strong>{statusText(check.status)}</strong>
										{#if check.cell}<span class="reason"> · {text.columns.cell} {check.cell}</span>{/if}
									</dd>
								</div>
							</dl>
							{#if check.range && check.cell}
								<p class="reason">
									{fill(check.status === 'known_exception' ? text.rangeNote : text.rangeDiffers, {
										cell: check.cell,
										range: check.range,
										reproduced: numberText(check.reproduced),
										computed: numberText(check.computed),
										sheet: numberText(check.sheet)
									})}
								</p>
							{/if}
						</li>
					{/each}
				</ul>

				<h3>{text.partners.heading}</h3>
				{#if !scope.partnersFound}
					<p>{text.partners.none}</p>
				{:else}
					<ul class="plain" aria-label={`${text.partners.caption} (${scopeText(scope.scope)})`}>
						{#each scope.partners as partner (partner.name)}
							<li class="item" data-status={partner.status}>
								<p class="title">{partner.name}</p>
								<p>
									{text.columns.sheet}
									{numberText(partner.sheet)} · {text.columns.computed}
									{partner.computed} ·
									<strong>{statusText(partner.status)}</strong>
								</p>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/each}

		{#if exceptions.range || exceptions.blank || exceptions.weighting.length > 0}
			<section aria-labelledby="exceptions-heading">
				<h2 id="exceptions-heading">{text.exceptions.heading}</h2>
				<ul class="plain">
					{#if exceptions.range}
						<li class="card">{text.exceptions.hardCodedRange}</li>
					{/if}
					{#if exceptions.blank}
						<li class="card">{text.exceptions.blankPartner}</li>
					{/if}
					{#each exceptions.weighting as note (note.scope)}
						<li class="card">
							{fill(
								note.sheet === null
									? text.exceptions.tournamentWeightingNoSheet
									: text.exceptions.tournamentWeighting,
								{ value: numberText(note.value), sheet: numberText(note.sheet) }
							)}
						</li>
					{/each}
				</ul>
			</section>
		{/if}
	{/if}
</main>

<style>
	h2 {
		margin: calc(var(--space) * 2) 0 0.5rem;
		font-size: 1.25rem;
	}

	h3 {
		margin: var(--space) 0 0.25rem;
		font-size: 1rem;
	}

	.status {
		padding: 0.5rem var(--space);
		border: 2px solid var(--color-primary);
		border-radius: 0.5rem;
		background: var(--color-surface);
	}

	.plain {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.card {
		margin-bottom: var(--space);
		padding: var(--space);
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
		background: var(--color-surface);
		overflow-wrap: anywhere;
	}

	.reason {
		color: var(--color-text-muted);
	}

	.totals {
		margin: 0;
	}

	.totals div {
		display: flex;
		justify-content: space-between;
		gap: var(--space);
		padding: 0.25rem 0;
		border-bottom: 1px solid var(--color-text-muted);
	}

	.totals dt,
	.totals dd {
		margin: 0;
	}

	/* One check per item, ruled like the summary above. */
	.item {
		padding: 0.5rem 0;
		border-bottom: 1px solid var(--color-text-muted);
	}

	.item p {
		margin: 0 0 0.25rem;
	}

	.title {
		font-weight: 600;
	}

	/* Label and value side by side; numbers never break, text wraps inside its own column. */
	.facts {
		display: grid;
		grid-template-columns: max-content minmax(0, 1fr);
		gap: 0.125rem 0.75rem;
		margin: 0;
	}

	.facts div {
		display: contents;
	}

	.facts dt {
		color: var(--color-text-muted);
	}

	.facts dd {
		margin: 0;
		overflow-wrap: anywhere;
		font-variant-numeric: tabular-nums;
	}

	/* Not found and known exceptions are told apart by text; a differing item also gets a heavy rule. */
	.item[data-status='differs'] {
		border-bottom-width: 4px;
	}
</style>
