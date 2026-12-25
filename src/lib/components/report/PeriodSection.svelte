<script lang="ts">
	import ReportTable from '$lib/components/ReportTable.svelte';
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import type { Report } from '$lib/server/stats/report';

	let { period }: { period: NonNullable<Report['period']> } = $props();

	const text = nl.report;
	const fields = ['dates', 'competitions', 'grades', 'items', 'cards'] as const;
	const counted = (count: number, one: string, many: string) =>
		count === 1 ? one : fill(many, { count });
</script>

<section aria-labelledby="report-period">
	<h2 id="report-period">{text.sections.period}</h2>
	<ReportTable
		caption={text.coverageCaption}
		columns={[text.data, text.known]}
		rows={fields.map((field) => [text.fields[field], fill(text.ofTotal, { ...period[field] })])}
	/>
	{#if period.undated > 0}
		<p>{counted(period.undated, text.undatedOne, text.undatedMany)}</p>
	{/if}
	{#if period.unknownDiscipline > 0}
		<p>
			{counted(period.unknownDiscipline, text.unknownDisciplineOne, text.unknownDisciplineMany)}
		</p>
	{/if}
</section>
