<!-- What waits on this device to reach the server, and the triggers that send it: start, the
     connection coming back, the app becoming visible, the backoff timer and the button. It also
     has the service worker store the pages that must open offline. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import { errorText } from '$lib/match-errors';
	import {
		announceOutbox,
		OUTBOX_EVENT,
		outboxStore,
		syncNow,
		warmPages
	} from '$lib/offline/client';
	import { discard, waiting, type OutboxRecord } from '$lib/offline/outbox';
	import { nextAttempt, type SyncResult } from '$lib/offline/sync';
	import { internalPathname, toPublic } from '$lib/urls';

	let { userId }: { userId: string } = $props();

	const text = nl.offline;
	let records: OutboxRecord[] = $state([]);
	let loginNeeded = $state(false);
	let syncedSome = $state(false);
	let sending = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	const failed = $derived(records.filter((record) => record.state === 'error').length);
	const pending = $derived(records.length - failed);
	const count = (number: number, one: string, many: string) =>
		number === 0 ? '' : number === 1 ? one : fill(many, { count: number });
	// One sentence, announced by screen readers when it changes.
	const summary = $derived(
		[
			count(pending, text.pendingOne, text.pendingMany),
			count(failed, text.failedOne, text.failedMany),
			loginNeeded && records.length > 0 ? text.loginToSync : '',
			syncedSome && records.length === 0 ? text.synced : ''
		]
			.filter(Boolean)
			.join(' ')
	);
	// The way back after logging in.
	const here = $derived(encodeURIComponent(page.url.pathname + page.url.search));

	const reason = (record: OutboxRecord) => {
		const first = Object.entries(record.errors ?? {})[0];
		return first ? errorText(...first) : errorText('_form', record.code ?? 'refused');
	};
	const editable = (record: OutboxRecord) => record.code !== 'deleted' && record.code !== 'missing';

	async function refresh() {
		records = await waiting(outboxStore(), userId);
		clearTimeout(timer);
		const due = loginNeeded ? null : nextAttempt(records);
		// Never sooner than a second: a record another tab is sending is still "due".
		if (due !== null) timer = setTimeout(() => sync(), Math.max(1000, due - Date.now()));
	}

	function sync(force = false) {
		return syncNow(userId, force).then(
			() => {},
			(error) => console.error('Synchronising failed', error)
		);
	}

	// Not `disabled`: that would drop the keyboard focus from the button.
	async function syncByHand() {
		if (sending) return;
		sending = true;
		await sync(true);
		sending = false;
	}

	async function remove(record: OutboxRecord) {
		if (!confirm(text.discardConfirm)) return;
		await discard(outboxStore(), record.id, new Date().toISOString());
		announceOutbox();
	}

	function changed(event: Event) {
		const result = (event as CustomEvent<Partial<SyncResult>>).detail;
		if (result.loginNeeded !== undefined) loginNeeded = result.loginNeeded;
		if (result.synced?.length) syncedSome = true;
		void refresh().catch(() => {});
	}

	function visible() {
		if (document.visibilityState === 'visible') sync();
	}

	// A connection that returns is a reason to try at once, whatever the backoff says.
	const online = () => sync(true);

	/** The pages that must open offline, and the one being looked at. */
	async function warm() {
		if (!('serviceWorker' in navigator)) return;
		await navigator.serviceWorker.ready;
		const match = /^\/matches\/[0-9a-f-]{36}/.exec(internalPathname(location.pathname))?.[0];
		const urls = ['/', '/matches', '/matches/new'].map(toPublic);
		urls.push(location.pathname + location.search);
		if (match) urls.push(toPublic(`${match}/edit`));
		await warmPages(urls);
	}

	onMount(() => {
		window.addEventListener(OUTBOX_EVENT, changed);
		window.addEventListener('online', online);
		document.addEventListener('visibilitychange', visible);
		sync(true);
		void warm();
		return () => {
			clearTimeout(timer);
			window.removeEventListener(OUTBOX_EVENT, changed);
			window.removeEventListener('online', online);
			document.removeEventListener('visibilitychange', visible);
		};
	});
</script>

<div class="offline page-column" class:empty={!summary}>
	<p class="summary" aria-live="polite" aria-atomic="true">{summary}</p>
	{#if records.length > 0}
		<section aria-label={text.heading}>
			{#if loginNeeded}
				<p>
					<a class="button block" href={resolve(toPublic(`/login?redirectTo=${here}`) as '/')}>
						{text.login}
					</a>
				</p>
			{/if}
			<ul>
				{#each records as record (record.id)}
					<li>
						<strong>{record.label}</strong>
						{#if record.state === 'error'}
							<p class="field-error">{fill(text.failed, { reason: reason(record) })}</p>
						{:else}
							<p class="hint">{record.attempts > 0 ? text.retrying : text.waiting}</p>
						{/if}
						<div class="actions">
							{#if editable(record) && record.mode === 'new'}
								<a
									class="button secondary"
									href={resolve(toPublic(`/matches/new?outbox=${record.id}`) as '/')}
								>
									{text.edit}
								</a>
							{:else if editable(record)}
								<a
									class="button secondary"
									href={resolve(toPublic(`/matches/${record.id}/edit`) as '/')}
								>
									{text.edit}
								</a>
							{/if}
							{#if record.state === 'error'}
								<button class="button secondary" type="button" onclick={() => remove(record)}>
									{text.discard}
								</button>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
			{#if pending > 0}
				<button
					class="button secondary block"
					type="button"
					aria-disabled={sending}
					onclick={syncByHand}
				>
					{sending ? text.syncing : text.syncNow}
				</button>
			{/if}
		</section>
	{/if}
</div>

<style>
	.offline {
		padding: 0.75rem var(--space);
		border: 2px solid var(--color-primary);
		border-radius: 0.5rem;
		background: var(--color-surface);
		overflow-wrap: anywhere;
	}

	/* The live region stays in the page, so that a first message is announced. */
	.offline.empty {
		margin: 0;
		padding: 0;
		border: 0;
	}

	.summary {
		margin: 0;
		font-weight: 600;
	}

	ul {
		margin: 0.5rem 0;
		padding: 0;
		list-style: none;
	}

	li {
		padding: 0.5rem 0;
		border-top: 1px solid var(--color-text-muted);
	}

	li p {
		margin: 0.25rem 0;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
</style>
