<script lang="ts">
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import ManageNav from '$lib/components/ManageNav.svelte';
	import SelectField from '$lib/components/SelectField.svelte';
	import TextField from '$lib/components/TextField.svelte';
	import { problemsOf } from '$lib/competition-form';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let { data, form } = $props();

	const text = nl.manage.seasons;

	/** What was typed and refused in one of the forms of this page. */
	const values = (name: string) => (form?.form === name ? form.values : {});
	const errors = (name: string) => (form?.form === name ? form.errors : {});
	/** The dates form of one season. */
	const isDates = (id: string) => form?.form === 'dates' && form.values.id === id;

	const problems = $derived(
		problemsOf(form?.errors, (field) =>
			form?.form === 'dates' ? `${field}-${form.values.id}` : field
		)
	);
</script>

<svelte:head>
	<title>{text.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{text.title}</h1>
	<ManageNav />

	{#if form}
		{#key form}<ErrorSummary {problems} />{/key}
	{:else if data.rolled !== null}
		<p class="notice" role="status">{fill(text.rolled, { count: data.rolled })}</p>
	{:else if data.saved}
		<p class="notice" role="status">{nl.manage.saved}</p>
	{/if}

	<h2>{text.list}</h2>
	{#if data.seasons.length === 0}
		<p>{text.none}</p>
	{:else}
		<ul>
			{#each data.seasons as season (season.id)}
				<li>
					<strong>{season.label}</strong>
					<span class="line">{fill(text.dates, { start: season.start, end: season.end })}</span>
					<span class="line">{fill(text.competitions, { count: season.competitions })}</span>
					<details open={isDates(season.id)}>
						<summary>{fill(text.editDates, { season: season.label })}</summary>
						<form method="POST" action={toPublic('?/dates')}>
							<input type="hidden" name="id" value={season.id} />
							<TextField
								id={`start-${season.id}`}
								name="start"
								type="date"
								label={text.start}
								value={isDates(season.id) ? form?.values.start : (season.startDate ?? '')}
								error={isDates(season.id) ? form?.errors.start : undefined}
							/>
							<TextField
								id={`end-${season.id}`}
								name="end"
								type="date"
								label={text.end}
								value={isDates(season.id) ? form?.values.end : (season.endDate ?? '')}
								error={isDates(season.id) ? form?.errors.end : undefined}
							/>
							<button class="button secondary" type="submit">{nl.manage.save}</button>
						</form>
					</details>
				</li>
			{/each}
		</ul>

		<h2>{text.rolloverHeading}</h2>
		<p>{text.rolloverIntro}</p>
		<form method="POST" action={toPublic('?/rollover')}>
			<SelectField
				id="from"
				label={text.from}
				choices={data.seasons.map((season) => ({ value: season.id, label: season.label }))}
				value={values('rollover').from ?? data.suggested.from}
				error={errors('rollover').from}
			/>
			<TextField
				id="to"
				label={text.to}
				value={values('rollover').to ?? data.suggested.to}
				hint={text.labelHint}
				error={errors('rollover').to}
				maxlength={9}
			/>
			<button class="button block" type="submit">{text.rollover}</button>
		</form>
	{/if}

	<h2>{text.createHeading}</h2>
	<form method="POST" action={toPublic('?/create')}>
		<TextField
			id="label"
			label={text.labelField}
			value={values('create').label}
			hint={text.labelHint}
			error={errors('create').label}
			maxlength={9}
		/>
		<TextField
			id="start"
			type="date"
			label={text.start}
			value={values('create').start}
			hint={text.datesHint}
			error={errors('create').start}
		/>
		<TextField
			id="end"
			type="date"
			label={text.end}
			value={values('create').end}
			error={errors('create').end}
		/>
		<button class="button block" type="submit">{text.create}</button>
	</form>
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
	}

	.line {
		display: block;
		color: var(--color-text-muted);
	}

	summary {
		min-height: var(--tap-target);
		padding: 0.5rem 0;
		cursor: pointer;
	}
</style>
