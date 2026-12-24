<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { nl } from '$lib/i18n/nl';
	import { internalPathname, toPublic } from '$lib/urls';

	const text = nl.manage;
	const links = [
		['/seasons', text.tabs.seasons],
		['/competitions', text.tabs.competitions],
		['/teams', text.tabs.teams],
		['/venues', text.tabs.venues]
	] as const;
</script>

<nav aria-label={text.label}>
	{#each links as [path, label] (path)}
		<a
			class="button secondary"
			href={resolve(toPublic(path) as '/')}
			aria-current={internalPathname(page.url.pathname).startsWith(path) ? 'page' : undefined}
		>
			{label}
		</a>
	{/each}
</nav>

<style>
	nav {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-bottom: var(--space);
	}

	a[aria-current='page'] {
		text-decoration: underline;
		text-decoration-thickness: 0.2rem;
		text-underline-offset: 0.25em;
	}
</style>
