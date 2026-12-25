<script lang="ts">
	import { fromText, sourceLine } from '$lib/components/feedback-text';
	import { formatDate } from '$lib/format';
	import { nl } from '$lib/i18n/nl';
	import type { Report } from '$lib/server/stats/report';

	let { points }: { points: NonNullable<Report['points']> } = $props();

	const text = nl.feedback;
</script>

<section aria-labelledby="report-points">
	<h2 id="report-points">{nl.report.sections.points}</h2>
	<p>{nl.report.pointsHint}</p>
	{#if points.length === 0}
		<p>{nl.report.noPoints}</p>
	{:else}
		<ul>
			{#each points as point (point.id)}
				<li>
					<p>
						{sourceLine(
							text.statuses[point.status],
							formatDate(point.date),
							fromText(point.from, point.fromName),
							point.item && nl.matches.items[point.item]
						)}
					</p>
					{#if point.text === null}
						<p class="hint">{nl.report.textLeftOut}</p>
					{:else}
						<blockquote class="written">{point.text}</blockquote>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>
