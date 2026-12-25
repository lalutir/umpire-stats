<script lang="ts">
	import { resolve } from '$app/paths';
	import ErrorSummary from '$lib/components/ErrorSummary.svelte';
	import RecoveryCodes from '$lib/components/RecoveryCodes.svelte';
	import { nl } from '$lib/i18n/nl';
	import { toPublic } from '$lib/urls';

	let { data, form } = $props();

	const message = $derived(form?.message ?? null);
	const recoveryCodes = $derived(form?.recoveryCodes ?? null);
	const codeInvalid = $derived(Boolean(message) && form?.kind === 'regenerate');
</script>

<svelte:head>
	<title>{nl.settings.title} - {nl.app.name}</title>
</svelte:head>

<main>
	<h1>{nl.settings.heading}</h1>

	{#if message && (form?.kind === 'regenerate' || message === nl.settings.unauthorised)}
		<ErrorSummary problems={[{ field: 'recovery-code', id: 'recovery-error', text: message }]} />
	{:else if message}
		<p class="status" role="status">{message}</p>
	{/if}

	<section aria-labelledby="sessions-heading">
		<h2 id="sessions-heading">{nl.settings.sessions.heading}</h2>
		<p>{nl.settings.sessions.intro}</p>

		{#if data.sessions.length === 0}
			<p>{nl.settings.sessions.none}</p>
		{:else}
			<ul class="sessions">
				{#each data.sessions as item (item.id)}
					<li>
						<p class="device">
							<strong>{item.deviceLabel}</strong>
							{#if item.current}<span class="badge">{nl.settings.sessions.current}</span>{/if}
						</p>
						<dl>
							<div>
								<dt>{nl.settings.sessions.created}</dt>
								<dd><time datetime={item.createdAt}>{item.createdText}</time></dd>
							</div>
							<div>
								<dt>{nl.settings.sessions.lastSeen}</dt>
								<dd><time datetime={item.lastSeenAt}>{item.lastSeenText}</time></dd>
							</div>
						</dl>
						{#if !item.current}
							<form method="POST" action={toPublic('?/revoke')}>
								<input type="hidden" name="sessionId" value={item.id} />
								<button class="button secondary" type="submit">
									{nl.settings.sessions.revoke}
									<span class="visually-hidden">({item.deviceLabel}, {item.createdText})</span>
								</button>
							</form>
						{/if}
					</li>
				{/each}
			</ul>
			{#if data.sessions.length > 1}
				<form method="POST" action={toPublic('?/revokeOthers')}>
					<button class="button secondary block" type="submit">
						{nl.settings.sessions.revokeOthers}
					</button>
				</form>
			{/if}
		{/if}
	</section>

	<section aria-labelledby="recovery-heading">
		<h2 id="recovery-heading">{nl.settings.recovery.heading}</h2>
		<p>{nl.settings.recovery.remaining}: <strong>{data.usableRecoveryCodes}</strong></p>

		{#if recoveryCodes}
			<h3>{nl.settings.recovery.newHeading}</h3>
			<p>{nl.settings.recovery.newIntro}</p>
			<RecoveryCodes codes={recoveryCodes} />
		{:else}
			<p>{nl.settings.recovery.intro}</p>
			<form method="POST" action={toPublic('?/regenerate')}>
				<div class="field">
					<label for="recovery-code">{nl.settings.recovery.code}</label>
					<input
						id="recovery-code"
						name="code"
						type="text"
						inputmode="numeric"
						autocomplete="one-time-code"
						pattern="[0-9 ]*"
						aria-invalid={codeInvalid || undefined}
						aria-describedby={codeInvalid ? 'recovery-error' : undefined}
						required
					/>
				</div>
				<button class="button block" type="submit">{nl.settings.recovery.submit}</button>
			</form>
		{/if}
	</section>

	<section aria-labelledby="backup-heading">
		<h2 id="backup-heading">{nl.settings.backup.heading}</h2>
		<p>{nl.settings.backup.intro}</p>
		{#if data.snapshot.date}
			<p>
				{nl.settings.backup.last}:
				<strong><time datetime={data.snapshot.date}>{data.snapshot.dateText}</time></strong>
			</p>
			{#if data.snapshot.state === 'stale'}
				<p class="notice">{nl.settings.backup.stale}</p>
			{/if}
		{:else}
			<p class="notice">{nl.settings.backup.none}</p>
		{/if}
		<a class="button secondary block" href={resolve(toPublic('/export') as '/')}>
			{nl.settings.backup.export}
		</a>
	</section>
</main>

<style>
	h2 {
		margin: calc(var(--space) * 2) 0 0.5rem;
		font-size: 1.25rem;
	}

	.sessions {
		margin: 0 0 var(--space);
		padding: 0;
		list-style: none;
	}

	.sessions li {
		margin-bottom: var(--space);
		padding: var(--space);
		border: 2px solid var(--color-text-muted);
		border-radius: 0.5rem;
		background: var(--color-surface);
	}

	.device {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 0.5rem;
		margin: 0 0 0.5rem;
	}

	.badge {
		/* A narrow screen moves the whole pill to the next line instead of splitting it. */
		white-space: nowrap;
		padding: 0.125rem 0.5rem;
		border: 2px solid var(--color-primary);
		border-radius: 1rem;
		color: var(--color-primary);
		font-size: 0.85rem;
		font-weight: 600;
	}

	dl {
		margin: 0 0 var(--space);
	}

	/* The card of the device in use has no button below: no extra space either. */
	dl:last-child {
		margin-bottom: 0;
	}

	dl div {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	dt {
		/* Equal label width, so the dates line up under each other. */
		min-width: 7rem;
		color: var(--color-text-muted);
	}

	dd {
		margin: 0;
	}

	.status {
		padding: 0.5rem var(--space);
		border: 2px solid var(--color-primary);
		border-radius: 0.5rem;
		background: var(--color-surface);
	}
</style>
