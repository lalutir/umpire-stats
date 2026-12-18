<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { registerServiceWorker } from '$lib/pwa/register';

	let { children } = $props();

	onMount(() => {
		void registerServiceWorker();
	});
</script>

{@render children()}
