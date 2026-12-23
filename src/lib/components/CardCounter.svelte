<script lang="ts">
	import { fill } from '$lib/i18n/format';
	import { nl } from '$lib/i18n/nl';
	import { MAX_CARDS } from '$lib/match-form';

	interface Props {
		name: string;
		label: string;
		/** Empty is unknown; the field then stays empty until it is set. */
		value: string;
		error?: string;
	}

	let { name, label, value = $bindable(), error }: Props = $props();

	/** From empty, plus gives 1 and minus gives 0. */
	function step(by: number) {
		const current = Number.parseInt(value, 10);
		const next = (Number.isNaN(current) ? 0 : current) + by;
		value = String(Math.min(MAX_CARDS, Math.max(0, next)));
	}
</script>

<div class="field">
	<label for={name}>{label}</label>
	<div class="counter">
		<button
			class="button secondary"
			type="button"
			aria-label={fill(nl.matches.less, { label })}
			onclick={() => step(-1)}
		>
			−
		</button>
		<input
			id={name}
			{name}
			type="text"
			inputmode="numeric"
			autocomplete="off"
			bind:value
			aria-invalid={error ? 'true' : undefined}
			aria-describedby={error ? `${name}-error` : undefined}
		/>
		<button
			class="button secondary"
			type="button"
			aria-label={fill(nl.matches.more, { label })}
			onclick={() => step(1)}
		>
			+
		</button>
	</div>
	{#if error}<p class="field-error" id={`${name}-error`}>{error}</p>{/if}
</div>

<style>
	.counter {
		display: grid;
		grid-template-columns: 4rem 1fr 4rem;
		gap: 0.5rem;
	}

	.counter .button {
		min-height: 3rem;
		font-size: 1.5rem;
	}

	.counter input {
		text-align: center;
	}
</style>
