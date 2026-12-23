<script lang="ts">
	// A picture of numbers that a table next to it holds too, so it is hidden from screen readers.
	// Points are placed by order, not by date. The marker is dashed and has a text label.
	let {
		points,
		marker,
		markerLabel
	}: {
		points: { key: string; value: number; rolling: number }[];
		/** The index of the first point after a change, or -1. */
		marker: number;
		markerLabel: string;
	} = $props();

	const WIDTH = 320;
	const HEIGHT = 140;
	const PAD = 20;

	const x = (index: number) =>
		points.length === 1 ? WIDTH / 2 : PAD + (index * (WIDTH - 2 * PAD)) / (points.length - 1);
	// The grade scale runs from 1 to 10.
	const y = (value: number) => HEIGHT - PAD - ((value - 1) / 9) * (HEIGHT - 2 * PAD);
	const line = (pick: (point: (typeof points)[number]) => number) =>
		points.map((point, index) => `${x(index).toFixed(1)},${y(pick(point)).toFixed(1)}`).join(' ');
</script>

<div class="chart" aria-hidden="true">
	<svg viewBox="0 0 {WIDTH} {HEIGHT}" width="100%" focusable="false">
		{#each [1, 4, 7, 10] as value (value)}
			<line class="grid" x1={PAD} x2={WIDTH - PAD} y1={y(value)} y2={y(value)} />
			<text x="0" y={y(value) + 4}>{value}</text>
		{/each}
		<polyline class="grade" points={line((point) => point.value)} />
		<polyline class="rolling" points={line((point) => point.rolling)} />
		{#each points as point, index (point.key)}
			<circle cx={x(index)} cy={y(point.value)} r="2.5" />
		{/each}
		{#if marker >= 0}
			<line class="marker" x1={x(marker)} x2={x(marker)} y1={PAD / 2} y2={HEIGHT - PAD} />
			<!-- Anchored inwards near an edge, so the label is not cut off. -->
			<text
				x={x(marker)}
				y={HEIGHT - 4}
				text-anchor={x(marker) < WIDTH / 4
					? 'start'
					: x(marker) > (3 * WIDTH) / 4
						? 'end'
						: 'middle'}
			>
				{markerLabel}
			</text>
		{/if}
	</svg>
</div>

<style>
	.chart {
		margin-bottom: var(--space);
	}

	.grid {
		stroke: var(--color-tint-active);
	}

	.grade,
	.rolling {
		fill: none;
		stroke: var(--color-primary);
	}

	.rolling {
		stroke-width: 3;
	}

	circle {
		fill: var(--color-primary);
	}

	.marker {
		stroke: var(--color-text);
		stroke-dasharray: 4 3;
	}

	text {
		fill: var(--color-text);
		font-size: 10px;
	}
</style>
