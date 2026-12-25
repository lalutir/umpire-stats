<script lang="ts">
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import { formatDate } from '$lib/format';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import { ANCHOR, publicName, publicValue, toPublic } from '$lib/urls';

	let { data, form } = $props();

	const text = nl.bulk;

	// After a refused request the page comes back with what was chosen and typed: keep it.
	function keptIds(): string[] {
		const onPage = new Set(data.list.items.map((item) => item.id));
		return (form?.ids ?? []).filter((id) => onPage.has(id));
	}
	const keptDiscipline = $derived(form?.discipline ?? '');
	const keptCompetition = $derived(form?.competition ?? '');
	let chosen: string[] = $state(keptIds());

	const scopeText = (scope: string) => (text.scope as Record<string, string>)[scope] ?? scope;
	const sourceText = (source: string) => (text.source as Record<string, string>)[source] ?? source;

	function titleText(item: (typeof data.list.items)[number]): string {
		const seq = item.seq === null ? text.item.noSeq : fill(text.item.seq, { seq: item.seq });
		return `${item.seasonLabel} · ${scopeText(item.scope)} · ${seq}`;
	}

	function disciplineText(discipline: string | null): string {
		return discipline === 'outdoor'
			? nl.import.discipline.outdoor
			: discipline === 'indoor'
				? nl.import.discipline.indoor
				: nl.import.discipline.unknown;
	}

	function teamsText(item: (typeof data.list.items)[number]): string {
		const home = item.home ?? item.homeCountry;
		const away = item.away ?? item.awayCountry;
		return home && away ? `${home} – ${away}` : text.item.unknownTeams;
	}

	const summaryText = $derived(
		fill(data.list.total === 1 ? text.list.summaryOne : text.list.summary, {
			total: data.list.total,
			page: data.list.page,
			pages: data.list.pages
		})
	);

	const formAction = $derived(toPublic(data.query ? `?/apply&${data.query}` : '?/apply'));
</script>

<svelte:head>
	<title>{text.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{text.heading}</h1>
	<p>{text.intro}</p>

	{#if form?.message}
		<ErrorSummary problems={[{ field: form.field, text: form.message }]} />
	{:else if data.done}
		<p class="status" role="status">
			{data.done.changed === 0
				? text.done.none
				: fill(text.done.some, { changed: data.done.changed, selected: data.done.selected })}
		</p>
	{/if}

	<form class="filter" method="GET" aria-labelledby="filter-heading">
		<h2 id="filter-heading">{text.filter.heading}</h2>
		<div class="field">
			<label for="season">{text.filter.season}</label>
			<select id="season" name={publicName('season')}>
				<option value="" selected={data.filter.season === ''}>{text.filter.allSeasons}</option>
				{#each data.seasons as season (season.id)}
					<option value={season.id} selected={data.filter.season === season.id}>
						{season.label}
					</option>
				{/each}
			</select>
		</div>
		<div class="field">
			<label for="scope">{text.filter.scope}</label>
			<select id="scope" name={publicName('scope')}>
				<option value="" selected={data.filter.scope === ''}>{text.filter.allScopes}</option>
				<option
					value={publicValue('scope', 'national')}
					selected={data.filter.scope === 'national'}
				>
					{text.scope.national}
				</option>
				<option
					value={publicValue('scope', 'international')}
					selected={data.filter.scope === 'international'}
				>
					{text.scope.international}
				</option>
			</select>
		</div>
		<div class="field">
			<label for="source">{text.filter.source}</label>
			<select id="source" name={publicName('source')}>
				<option value="" selected={data.filter.source === ''}>{text.filter.allSources}</option>
				{#each Object.entries(text.source) as [value, label] (value)}
					<option value={publicValue('source', value)} selected={data.filter.source === value}>
						{label}
					</option>
				{/each}
			</select>
		</div>
		<label class="choice">
			<input type="checkbox" name={publicName('empty')} value="1" checked={data.filter.empty} />
			<span>{text.filter.noDiscipline}</span>
		</label>
		<button class="button secondary block" type="submit">{text.filter.submit}</button>
	</form>

	<form method="POST" action={formAction}>
		<section aria-labelledby={ANCHOR.list}>
			<h2 id={ANCHOR.list}>{text.list.heading}</h2>
			<p>{summaryText}</p>
			{#if data.list.items.length === 0}
				<p>{text.list.none}</p>
			{:else}
				<fieldset>
					<legend>{text.list.legend}</legend>
					<p class="hint">{fill(text.list.maxHint, { max: data.maxIds })}</p>
					<div class="selectors">
						<button
							class="button secondary"
							type="button"
							onclick={() => (chosen = data.list.items.map((item) => item.id))}
						>
							{text.list.selectAll}
						</button>
						<button class="button secondary" type="button" onclick={() => (chosen = [])}>
							{text.list.selectNone}
						</button>
					</div>
					<p class="hint" role="status">
						{fill(text.list.selectedCount, { count: chosen.length })}
					</p>
					<ul class="items">
						{#each data.list.items as item (item.id)}
							<li>
								<label class="pick">
									<input type="checkbox" name="ids" value={item.id} bind:group={chosen} />
									<span>
										<strong>{titleText(item)}</strong>
										<span class="line">
											{disciplineText(item.discipline)}
											· {item.competition
												? fill(text.item.competition, { name: item.competition })
												: text.item.noCompetition}
										</span>
										<span class="line">
											{item.partner
												? fill(text.item.partner, { partner: item.partner })
												: text.item.noPartner}
										</span>
										<span class="line">
											{teamsText(item)} · {item.matchDate
												? formatDate(item.matchDate)
												: text.item.date}
											· {sourceText(item.source)}
										</span>
									</span>
								</label>
							</li>
						{/each}
					</ul>
				</fieldset>

				<h2>{text.form.heading}</h2>
				<div class="field">
					<label for="discipline">{text.form.discipline}</label>
					<select id="discipline" name="discipline">
						<option value="" selected={keptDiscipline === ''}>{text.form.keep}</option>
						<option value="outdoor" selected={keptDiscipline === 'outdoor'}>
							{nl.import.discipline.outdoor}
						</option>
						<option value="indoor" selected={keptDiscipline === 'indoor'}>
							{nl.import.discipline.indoor}
						</option>
					</select>
				</div>
				<div class="field">
					<label for="competition">{text.form.competition}</label>
					<input
						id="competition"
						name="competition"
						type="text"
						maxlength="120"
						autocomplete="off"
						value={keptCompetition}
						aria-describedby="competition-hint"
					/>
					<p id="competition-hint" class="hint">{text.form.competitionHint}</p>
				</div>
				<button class="button block" type="submit">{text.form.submit}</button>
			{/if}
		</section>
	</form>

	{#if data.list.pages > 1}
		<form class="pages" method="GET" aria-label={text.pages.label}>
			<input type="hidden" name={publicName('season')} value={data.filter.season} />
			<input
				type="hidden"
				name={publicName('scope')}
				value={publicValue('scope', data.filter.scope)}
			/>
			<input
				type="hidden"
				name={publicName('source')}
				value={publicValue('source', data.filter.source)}
			/>
			{#if data.filter.empty}<input type="hidden" name={publicName('empty')} value="1" />{/if}
			{#if data.list.page > 1}
				<button
					class="button secondary"
					type="submit"
					name={publicName('page')}
					value={data.list.page - 1}
				>
					{text.pages.previous}
				</button>
			{/if}
			{#if data.list.page < data.list.pages}
				<button
					class="button secondary next"
					type="submit"
					name={publicName('page')}
					value={data.list.page + 1}
				>
					{text.pages.next}
				</button>
			{/if}
		</form>
	{/if}
</main>

<style>
	h2 {
		margin: calc(var(--space) * 1.5) 0 0.5rem;
		font-size: 1.25rem;
	}

	.status {
		padding: 0.5rem var(--space);
		border: 2px solid var(--color-primary);
		border-radius: 0.5rem;
		background: var(--color-surface);
	}

	select,
	input[type='text'] {
		width: 100%;
		padding: 0.5rem 0.75rem;
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
		background: var(--color-surface);
		color: var(--color-text);
		font: inherit;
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

	.selectors {
		display: grid;
		gap: 0.5rem;
		margin-bottom: 0.5rem;
	}

	.items {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.items li {
		border-bottom: 1px solid var(--color-text-muted);
	}

	.pick,
	.choice {
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
		min-height: var(--tap-target);
		padding: 0.5rem 0;
	}

	.choice {
		align-items: center;
		margin-bottom: var(--space);
	}

	.pick input,
	.choice input {
		flex: none;
		width: 1.5rem;
		height: 1.5rem;
		accent-color: var(--color-primary);
	}

	.pick span {
		overflow-wrap: anywhere;
	}

	.line {
		display: block;
		color: var(--color-text-muted);
	}

	.pages {
		display: flex;
		justify-content: space-between;
		gap: var(--space);
		margin-top: var(--space);
	}

	/* "Volgende pagina" stays on the right on the first page, where there is no "Vorige pagina". */
	.pages .next {
		margin-left: auto;
	}
</style>
