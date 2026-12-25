<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { COMPETITION_SCOPES } from '$lib/enums';
	import { nl } from '$lib/i18n/nl';
	import type { StatsFilter } from '$lib/stats-query';
	import { groupName } from './cells';
	import { publicName, publicValue, toPublic } from '$lib/urls';

	// The global filters of every statistics page. A plain GET form, so the view is in the address.
	let {
		filter,
		options,
		path,
		keep = {}
	}: {
		filter: StatsFilter;
		options: { seasons: { value: string; label: string }[]; classes: string[] };
		/** The page the form is on. */
		path: string;
		/** Parameters of the page that filtering and clearing leave as they are. */
		keep?: Record<string, string>;
	} = $props();

	const text = nl.stats;
	const selects = $derived([
		{ name: 'season', label: text.season, choices: options.seasons },
		{
			name: 'discipline',
			label: text.discipline,
			choices: (['outdoor', 'indoor'] as const).map((value) => ({
				value,
				label: nl.matches.disciplines[value]
			}))
		},
		{
			name: 'scope',
			label: text.scope,
			choices: COMPETITION_SCOPES.map((value) => ({
				value,
				label: nl.matchList.scopes[value]
			}))
		},
		{
			name: 'class',
			label: text.classGroup,
			choices: options.classes.map((value) => ({ value, label: groupName(value) }))
		}
	] as const);
	const dates = [
		{ name: 'from', label: text.from },
		{ name: 'to', label: text.to }
	] as const;
	const filtered = $derived(Object.keys(filter).length > 0);
	const cleared = $derived(new URLSearchParams(keep).toString());
</script>

<!-- Rebuilt for every address. -->
{#key page.url.search}
	<details open={filtered}>
		<summary>{text.filters}</summary>
		<form method="GET">
			<div class="grid">
				{#each selects as select (select.name)}
					<div class="field">
						<label for={select.name}>{select.label}</label>
						<select id={select.name} name={publicName(select.name)}>
							<option value="">{text.all}</option>
							{#each select.choices as choice (choice.value)}
								<option
									value={publicValue(select.name, choice.value)}
									selected={choice.value === filter[select.name]}
								>
									{choice.label}
								</option>
							{/each}
						</select>
					</div>
				{/each}
				{#each dates as date (date.name)}
					<div class="field">
						<label for={date.name}>{date.label}</label>
						<input
							type="date"
							id={date.name}
							name={publicName(date.name)}
							value={filter[date.name] ?? ''}
						/>
					</div>
				{/each}
			</div>
			{#each Object.entries(keep) as [name, value] (name)}
				<input type="hidden" name={publicName(name)} value={publicValue(name, value)} />
			{/each}
			<p class="actions">
				<button class="button" type="submit">{text.apply}</button>
				<a class="button secondary" href={resolve(toPublic(`${path}?${cleared}`) as '/')}>
					{text.clear}
				</a>
			</p>
		</form>
	</details>
{/key}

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

	select,
	input[type='date'] {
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
</style>
