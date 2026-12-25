<script lang="ts">
	import { resolve } from '$app/paths';
	import FeedbackForm from '$lib/components/FeedbackForm.svelte';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let { data, form } = $props();

	const text = nl.feedback;
</script>

<svelte:head>
	<title>{text.newTitle} - {nl.app.name}</title>
</svelte:head>

<main>
	<p><a class="back" href={resolve(toPublic('/feedback') as '/')}>{text.back}</a></p>
	<h1>{text.newTitle}</h1>
	<FeedbackForm
		action="?/save"
		values={form?.values ?? { date: data.today }}
		matches={data.matches}
		errors={form?.errors}
		hidden={{ id: form?.values.id ?? data.id }}
	/>
</main>

<style>
	.back {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-target);
		color: var(--color-primary);
		font-weight: 600;
	}
</style>
