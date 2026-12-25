<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { formatDate } from '$lib/format';
	import { nl } from '$lib/i18n/nl';
	import { ANCHOR, internalQuery, publicName, publicValue, toPublic } from '$lib/urls';

	let { data } = $props();

	const text = nl.matchList;
	const query = $derived(data.query);
	// Without a direction in the address, each column has its own (newest first, A to Z). The form
	// must not send the one in use along, or it would carry over to the next column chosen.
	const chosenDirection = $derived(internalQuery(page.url.searchParams).get('dir'));
	const options = (labels: Record<string, string>) =>
		Object.entries(labels).map(([value, label]) => ({ value, label }));

	const selects = $derived([
		{ name: 'season', label: text.season, choices: data.options.seasons },
		{
			name: 'discipline',
			label: text.discipline,
			choices: options({
				outdoor: nl.matches.disciplines.outdoor,
				indoor: nl.matches.disciplines.indoor
			})
		},
		{ name: 'competition', label: text.competition, choices: data.options.competitions },
		{ name: 'scope', label: text.scope, choices: options(text.scopes) },
		{ name: 'team', label: text.team, choices: data.options.teams },
		{ name: 'venue', label: text.venue, choices: data.options.venues },
		{ name: 'partner', label: text.partner, choices: data.options.partners },
		{ name: 'role', label: text.role, choices: options(text.roles) },
		{ name: 'status', label: text.status, choices: options(nl.matches.statuses) }
	] as const);
	// The selects are the filters; "deleted" is a checkbox of its own.
	const filtered = $derived(query.deleted || selects.some(({ name }) => query[name]));

	function title(item: (typeof data.matches)[number]): string {
		return item.home || item.away
			? `${item.home ?? '?'} – ${item.away ?? '?'}`
			: nl.matches.unknownTeams;
	}
</script>

<svelte:head>
	<title>{nl.matches.listTitle} - {nl.app.name}</title>
</svelte:head>

{#snippet sorting()}
	<div class="field">
		<label for="sort">{text.sort}</label>
		<select id="sort" name={publicName('sort')}>
			{#each options(text.sorts) as choice (choice.value)}
				<option value={publicValue('sort', choice.value)} selected={choice.value === query.sort}>
					{choice.label}
				</option>
			{/each}
		</select>
	</div>
	<div class="field">
		<label for="dir">{text.direction}</label>
		<select id="dir" name={publicName('dir')}>
			<option value="">{text.directionDefault}</option>
			{#each options(text.directions) as choice (choice.value)}
				<option
					value={publicValue('dir', choice.value)}
					selected={choice.value === chosenDirection}
				>
					{choice.label}
				</option>
			{/each}
		</select>
	</div>
{/snippet}

<main>
	<h1>{nl.matches.listHeading}</h1>

	{#if data.saved}
		<p class="notice" role="status">
			{nl.matches.saved}
			<a href={resolve(toPublic(`/matches/${data.saved}/edit`) as '/')}>{nl.matches.savedLink}</a>
		</p>
	{/if}

	<p>
		<a class="button block" href={resolve(toPublic('/matches/new') as '/')}>{nl.matches.newLink}</a>
	</p>

	{#if data.statsQuery !== null}
		<p class="notice">
			{nl.stats.selection.notice}
			<a href={resolve(toPublic(`/stats?${data.statsQuery}`) as '/')}>{nl.stats.selection.back}</a>
			·
			<a href={resolve(toPublic('/matches') as '/')}>{nl.stats.selection.all}</a>
		</p>
		<!-- Only sorting here: the selection itself travels along in hidden fields. -->
		{#key page.url.search}
			<form method="GET" action="#{ANCHOR.results}">
				{#each [...page.url.searchParams] as [name, value] (name)}
					{#if name !== publicName('sort') && name !== publicName('dir')}
						<input type="hidden" {name} {value} />
					{/if}
				{/each}
				<div class="grid">
					{@render sorting()}
				</div>
				<p class="actions">
					<button class="button" type="submit">{text.apply}</button>
				</p>
			</form>
		{/key}
	{:else}
		<!-- A plain GET form, so the view is in the address. Rebuilt for every address: the controls
		     must follow "clear" and the back button too. -->
		{#key page.url.search}
			<details open={filtered}>
				<summary>{text.filters}</summary>
				<form method="GET" action="#{ANCHOR.results}">
					<div class="grid">
						{#each selects as select (select.name)}
							<div class="field">
								<label for={select.name}>{select.label}</label>
								<select id={select.name} name={publicName(select.name)}>
									<option value="">{text.all}</option>
									{#each select.choices as choice (choice.value)}
										<option
											value={publicValue(select.name, choice.value)}
											selected={choice.value === query[select.name]}
										>
											{choice.label}
										</option>
									{/each}
								</select>
							</div>
						{/each}
						{@render sorting()}
					</div>
					<label class="choice">
						<input type="checkbox" name={publicName('deleted')} value="1" checked={query.deleted} />
						{text.deleted}
					</label>
					<p class="actions">
						<button class="button" type="submit">{text.apply}</button>
						<a class="button secondary" href={resolve(toPublic('/matches') as '/')}>{text.clear}</a>
					</p>
				</form>
			</details>
		{/key}
	{/if}

	<!-- The filter form jumps here: on a phone the results are below the open form. -->
	<p id={ANCHOR.results} role="status">
		{data.matches.length === 1
			? text.countOne
			: text.countMany.replace('{count}', String(data.matches.length))}
	</p>

	{#if data.matches.length === 0}
		<!-- An empty selection of the statistics is not an empty database. -->
		<p>{filtered || data.statsQuery !== null ? text.noResults : nl.matches.empty}</p>
	{:else}
		<table>
			<caption class="visually-hidden">
				{query.deleted ? text.captionDeleted : text.caption}
			</caption>
			<thead>
				<tr>
					<th scope="col">{text.match}</th>
					<th scope="col">{text.date}</th>
					<th scope="col">{text.status}</th>
					<th scope="col" class="wide">{text.season}</th>
					<th scope="col" class="wide">{text.scope}</th>
					<th scope="col" class="wide">{text.discipline}</th>
					<th scope="col" class="wide">{text.competition}</th>
					<th scope="col" class="wide">{text.partner}</th>
					<th scope="col" class="wide">{text.venue}</th>
				</tr>
			</thead>
			<tbody>
				{#each data.matches as item (item.id)}
					<tr>
						<th scope="row" class="name">
							<a href={resolve(toPublic(`/matches/${item.id}`) as '/')}>{title(item)}</a>
							<!-- On a phone the season and partner columns are hidden. -->
							<span class="narrow">
								{item.season}{item.partner ? ` · ${item.partner}` : ''}
							</span>
						</th>
						<td class="date">{item.date ? formatDate(item.date) : nl.matches.noDate}</td>
						<td>{nl.matches.statuses[item.status]}</td>
						<td class="wide date">{item.season}</td>
						<td class="wide">{text.scopes[item.scope]}</td>
						<td class="wide">
							{item.discipline ? nl.matches.disciplines[item.discipline] : ''}
						</td>
						<td class="wide">{item.competition ?? ''}</td>
						<td class="wide">{item.partner ?? ''}</td>
						<td class="wide">{item.venue ?? ''}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
</main>

<style>
	summary {
		min-height: var(--tap-target);
		padding: 0.5rem 0;
		font-weight: 600;
		cursor: pointer;
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
		column-gap: var(--space);
	}

	select {
		width: 100%;
		padding: 0.5rem;
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
		background: var(--color-surface);
		color: var(--color-text);
		font: inherit;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		background: var(--color-surface);
		font-size: 0.9rem;
	}

	th,
	td {
		padding: 0.25rem 0.4rem;
		border-bottom: 1px solid var(--color-text-muted);
		text-align: left;
		vertical-align: top;
		/* Not "anywhere": that lets a column shrink until words break in the middle. */
		overflow-wrap: break-word;
	}

	tbody th {
		font-weight: 400;
	}

	th a {
		display: flex;
		align-items: center;
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
	}

	.date {
		white-space: nowrap;
	}

	/* Team names and partner: free text, which may be one very long word. */
	.name {
		overflow-wrap: anywhere;
	}

	.narrow {
		display: block;
		color: var(--color-text-muted);
	}

	.wide {
		display: none;
	}

	/* Nine columns need this much room to keep their words whole. */
	@media (min-width: 64rem) {
		main {
			max-width: 72rem;
		}

		.button.block {
			width: auto;
		}

		.narrow {
			display: none;
		}

		.wide {
			display: table-cell;
		}
	}
</style>
