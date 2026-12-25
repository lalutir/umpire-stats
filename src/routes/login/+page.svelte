<script lang="ts">
	import { onMount } from 'svelte';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import { nl } from '$lib/i18n/nl';
	import { clearPageCaches } from '$lib/offline/client';
	import { toPublic } from '$lib/urls';

	let { data, form } = $props();

	// The worker clears the stored pages when the server answers here; a worker from before the
	// Dutch addresses does not know this one.
	onMount(() => void clearPageCaches().catch(() => {}));

	// After a failed submit the action's answer decides which step to show again.
	const step = $derived(form?.step ?? data.step);
	const redirectTo = $derived(form?.redirectTo ?? data.redirectTo);
	const email = $derived(form?.email ?? '');
	const copy = $derived(step === 'second_factor' ? nl.login.secondFactor : nl.login);
	// An expired attempt says nothing about what was typed in the fields.
	const invalid = $derived(
		Boolean(form?.message) && form?.message !== nl.login.secondFactor.expired
	);
</script>

<svelte:head>
	<title>{copy.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{copy.heading}</h1>
	<p>{copy.intro}</p>

	{#if form?.message}
		<ErrorSummary
			problems={[
				{
					field: step === 'second_factor' ? 'login-code' : 'login-email',
					id: 'login-error',
					text: form.message
				}
			]}
		/>
	{/if}

	{#if step === 'second_factor'}
		<form method="POST" action={toPublic('?/code')}>
			<input type="hidden" name="redirectTo" value={redirectTo} />
			<div class="field">
				<label for="login-code">{nl.login.secondFactor.code}</label>
				<input
					id="login-code"
					name="code"
					type="text"
					autocomplete="one-time-code"
					autocapitalize="characters"
					autocorrect="off"
					spellcheck="false"
					required
					aria-invalid={invalid || undefined}
					aria-describedby={invalid ? 'login-error login-code-hint' : 'login-code-hint'}
				/>
				<p class="hint" id="login-code-hint">{nl.login.secondFactor.hint}</p>
			</div>
			<button class="button block" type="submit">{nl.login.secondFactor.submit}</button>
		</form>
		<form method="POST" action={toPublic('/logout')} class="again">
			<button class="button secondary block" type="submit">{nl.login.secondFactor.restart}</button>
		</form>
	{:else}
		<form method="POST" action={toPublic('?/password')}>
			<input type="hidden" name="redirectTo" value={redirectTo} />
			<div class="field">
				<label for="login-email">{nl.login.email}</label>
				<input
					id="login-email"
					name="email"
					type="email"
					autocomplete="username"
					inputmode="email"
					autocapitalize="none"
					spellcheck="false"
					{...email ? { value: email } : {}}
					aria-invalid={invalid || undefined}
					aria-describedby={invalid ? 'login-error' : undefined}
					required
				/>
			</div>
			<div class="field">
				<label for="login-password">{nl.login.password}</label>
				<input
					id="login-password"
					name="password"
					type="password"
					autocomplete="current-password"
					aria-invalid={invalid || undefined}
					aria-describedby={invalid ? 'login-error' : undefined}
					required
				/>
			</div>
			<button class="button block" type="submit">{nl.login.submit}</button>
		</form>
	{/if}

	<p class="note"><small>{nl.app.tagline}</small></p>
</main>

<style>
	.again {
		margin-top: var(--space);
	}

	.note {
		margin-top: calc(var(--space) * 2);
		color: var(--color-text-muted);
	}
</style>
