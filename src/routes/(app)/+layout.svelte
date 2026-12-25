<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import OfflineStatus from '$lib/components/OfflineStatus.svelte';
	import { nl } from '$lib/i18n/nl';
	import { clearPageCaches, outboxStore } from '$lib/offline/client';
	import { waiting } from '$lib/offline/outbox';
	import { ANCHOR, internalPathname, toPublic } from '$lib/urls';

	let { data, children } = $props();

	let logoutNotice = $state('');

	// The stored pages hold the owner's data: gone before the session ends. The outbox stays.
	async function logout(event: SubmitEvent) {
		event.preventDefault();
		const form = event.currentTarget as HTMLFormElement;
		if (!navigator.onLine) {
			await clearPageCaches();
			logoutNotice = nl.offline.logoutOffline;
			return;
		}
		const unsynced = await waiting(outboxStore(), data.userId).catch(() => []);
		if (unsynced.length > 0 && !confirm(nl.offline.logoutUnsynced)) return;
		// Should this fail, the login page deletes them.
		await clearPageCaches().catch(() => {});
		form.submit();
	}

	// Marks the link of the page that is open, for screen readers and (as a thicker underline) for
	// everyone else; colour alone never carries it.
	const here = $derived(internalPathname(page.url.pathname));
	// The list, a match and its edit page; the other pages under /matches have links of their own.
	const inMatches = $derived(/^\/matches(\/[0-9a-f]{8}-[0-9a-f-]{27}(\/edit)?)?$/.test(here));
	const inSettings = $derived(here === '/settings' || here === '/export');
	const inManage = $derived(/^\/(seasons|competitions|teams|venues)(\/|$)/.test(here));
</script>

<a class="skip-link" href="#{ANCHOR.main}">{nl.nav.skipToContent}</a>

<header class="bar">
	<nav aria-label={nl.nav.label}>
		<a href={resolve('/')} aria-current={here === '/' ? 'page' : undefined}>{nl.nav.home}</a>
		<a
			href={resolve(toPublic('/matches/new') as '/')}
			aria-current={here === '/matches/new' ? 'page' : undefined}
		>
			{nl.nav.newMatch}
		</a>
		<a href={resolve(toPublic('/matches') as '/')} aria-current={inMatches ? 'page' : undefined}>
			{nl.nav.matches}
		</a>
		<a
			href={resolve(toPublic('/stats') as '/')}
			aria-current={here.startsWith('/stats') ? 'page' : undefined}
		>
			{nl.nav.stats}
		</a>
		<a
			href={resolve(toPublic('/tournaments') as '/')}
			aria-current={here.startsWith('/tournaments') ? 'page' : undefined}
		>
			{nl.nav.tournaments}
		</a>
		<a
			href={resolve(toPublic('/feedback') as '/')}
			aria-current={here.startsWith('/feedback') ? 'page' : undefined}
		>
			{nl.nav.feedback}
		</a>
		<a
			href={resolve(toPublic('/import') as '/')}
			aria-current={here.startsWith('/import') ? 'page' : undefined}
		>
			{nl.nav.import}
		</a>
		<a
			href={resolve(toPublic('/matches/cards-missing') as '/')}
			aria-current={here === '/matches/cards-missing' ? 'page' : undefined}
		>
			{nl.nav.cards}
		</a>
		<a
			href={resolve(toPublic('/matches/bulk') as '/')}
			aria-current={here === '/matches/bulk' ? 'page' : undefined}
		>
			{nl.nav.bulk}
		</a>
		<a href={resolve(toPublic('/seasons') as '/')} aria-current={inManage ? 'page' : undefined}>
			{nl.nav.manage}
		</a>
		<a href={resolve(toPublic('/settings') as '/')} aria-current={inSettings ? 'page' : undefined}>
			{nl.nav.settings}
		</a>
	</nav>
	<!-- Logout is a POST (a link would let any page log you out). -->
	<form method="POST" action={toPublic('/logout')} onsubmit={logout}>
		<button class="button secondary" type="submit">{nl.nav.logout}</button>
	</form>
</header>

<div id={ANCHOR.main} class="main" tabindex="-1">
	{#if logoutNotice}
		<p class="notice page-column" role="alert">{logoutNotice}</p>
	{/if}
	<OfflineStatus userId={data.userId} />
	{@render children()}
</div>

<style>
	.bar {
		display: flex;
		/* At 320px the menu and the logout button do not fit within the padding: wrap, so the button
		   does not end up against the screen edge. */
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.25rem var(--space);
		padding: 0.5rem var(--space);
		background: var(--color-surface);
		border-bottom: 1px solid var(--color-text-muted);
	}

	nav {
		display: flex;
		/* Eleven links: wrap rather than push the logout button off a 390px screen. */
		flex-wrap: wrap;
		gap: 0.25rem;
	}

	nav a {
		display: inline-flex;
		align-items: center;
		min-height: var(--tap-target);
		padding: 0 0.75rem;
		color: var(--color-primary);
		border-radius: 0.5rem;
		font-weight: 600;
		text-underline-offset: 0.25em;
	}

	nav a[aria-current='page'] {
		text-decoration-thickness: 0.25rem;
	}

	@media (hover: hover) {
		nav a:hover {
			background: var(--color-tint);
		}
	}

	.main:focus {
		outline: none;
	}
</style>
