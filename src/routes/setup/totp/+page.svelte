<script lang="ts">
	import { resolve } from '$app/paths';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import RecoveryCodes from '$lib/components/RecoveryCodes.svelte';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let { data, form } = $props();

	const recoveryCodes = $derived(form?.recoveryCodes ?? null);
	const message = $derived(form?.message ?? null);
</script>

<svelte:head>
	<title>{recoveryCodes ? nl.setup.recovery.heading : nl.setup.title} - {nl.app.name}</title>
</svelte:head>

<main>
	{#if recoveryCodes}
		<h1>{nl.setup.recovery.heading}</h1>
		<p>{nl.setup.recovery.intro}</p>
		<RecoveryCodes codes={recoveryCodes} />
		<a class="button block" href={resolve('/')}>{nl.setup.recovery.done}</a>
	{:else if data.offer}
		<h1>{nl.setup.heading}</h1>
		<p>{nl.setup.intro}</p>

		{#if message}
			<ErrorSummary problems={[{ field: 'setup-code', id: 'setup-error', text: message }]} />
		{/if}

		<p>{nl.setup.step1}</p>
		<p class="key-label" id="manual-key-label">{nl.setup.manualKey}</p>
		<p class="key"><code>{data.offer.grouped}</code></p>
		<!-- An otpauth: link opens the authenticator app on the same phone. -->
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
		<p><a class="button secondary block" href={data.offer.uri}>{nl.setup.openApp}</a></p>

		<form method="POST" action={toPublic('?/confirm')}>
			<p>{nl.setup.step2}</p>
			<div class="field">
				<label for="setup-code">{nl.setup.code}</label>
				<input
					id="setup-code"
					name="code"
					type="text"
					inputmode="numeric"
					autocomplete="one-time-code"
					pattern="[0-9 ]*"
					aria-invalid={message ? true : undefined}
					aria-describedby={message ? 'setup-error' : undefined}
					required
				/>
			</div>
			<button class="button block" type="submit">{nl.setup.submit}</button>
		</form>
	{:else}
		<h1>{nl.setup.heading}</h1>
		<p><a class="button block" href={resolve('/')}>{nl.setup.recovery.done}</a></p>
	{/if}
</main>

<style>
	.key-label {
		margin-bottom: 0.25rem;
		font-weight: 600;
	}

	.key {
		margin-top: 0;
		padding: 0.75rem;
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
		background: var(--color-surface);
		font-size: 1.15rem;
		overflow-wrap: anywhere;
		/* One tap selects the whole key, to copy it into a password manager or authenticator. */
		-webkit-user-select: all;
		user-select: all;
	}

	.key code {
		font-size: inherit;
	}
</style>
