<script lang="ts">
	// A picture of numbers that a table next to it holds too, so it is hidden from screen readers.
	// Positions are SVG attributes: the security policy allows no inline styles. Series differ by
	// dash pattern, not by colour alone. Axes are numbered; the list below names them.
	let {
		axes,
		series,
		max = 10
	}: {
		axes: string[];
		series: { key: string; label: string; values: (number | null)[] }[];
		max?: number;
	} = $props();

	const CENTRE = 120;
	const RADIUS = 95;
	const DASHES = ['', '8 4', '2 3', '12 3 2 3', '5 2'];

	function point(axis: number, value: number): string {
		const angle = (axis / axes.length) * 2 * Math.PI - Math.PI / 2;
		const r = (value / max) * RADIUS;
		return `${(CENTRE + r * Math.cos(angle)).toFixed(1)},${(CENTRE + r * Math.sin(angle)).toFixed(1)}`;
	}

	const outline = (value: number) => axes.map((_, axis) => point(axis, value)).join(' ');
	const shape = (values: (number | null)[]) =>
		values.flatMap((value, axis) => (value === null ? [] : [point(axis, value)])).join(' ');
</script>

<div class="chart" aria-hidden="true">
	<svg viewBox="0 0 240 240" width="100%" focusable="false">
		{#each [0.5, 1] as part (part)}
			<polygon class="grid" points={outline(max * part)} />
		{/each}
		{#each axes as axis, index (axis)}
			{@const [endX, endY] = point(index, max).split(',')}
			{@const [x, y] = point(index, max * 1.15).split(',')}
			<line class="grid" x1={CENTRE} y1={CENTRE} x2={endX} y2={endY} />
			<text {x} {y} text-anchor="middle" dominant-baseline="middle">{index + 1}</text>
		{/each}
		{#each series as entry, index (entry.key)}
			<polygon
				class="series"
				stroke-dasharray={DASHES[index % DASHES.length]}
				points={shape(entry.values)}
			/>
		{/each}
	</svg>
	<ol>
		{#each axes as axis (axis)}
			<li>{axis}</li>
		{/each}
	</ol>
	<ul>
		{#each series as entry, index (entry.key)}
			<li>
				<svg width="40" height="8" focusable="false">
					<line
						class="series"
						x1="0"
						y1="4"
						x2="40"
						y2="4"
						stroke-dasharray={DASHES[index % DASHES.length]}
					/>
				</svg>
				{entry.label}
			</li>
		{/each}
	</ul>
</div>

<style>
	.chart {
		max-width: 20rem;
		margin: 0 auto var(--space);
		font-size: 0.9rem;
	}

	.grid {
		fill: none;
		stroke: var(--color-tint-active);
	}

	.series {
		fill: none;
		stroke: var(--color-primary);
		stroke-width: 2;
	}

	text {
		fill: var(--color-text);
		font-size: 12px;
	}

	ul {
		padding: 0;
		list-style: none;
	}
</style>
