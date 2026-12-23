<script lang="ts">
	import MergePanel from '$lib/components/MergePanel.svelte';

	let { data, form } = $props();
</script>

<MergePanel kind="venues" {data} refused={form?.errors} />
