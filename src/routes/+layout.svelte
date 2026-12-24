<script lang="ts">
	import '../app.css';
	import UpdatePrompt from '$lib/components/UpdatePrompt.svelte';

	let { children } = $props();
</script>

<UpdatePrompt />

{@render children()}
