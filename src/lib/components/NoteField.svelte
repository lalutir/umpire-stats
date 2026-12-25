<script lang="ts">
	interface Props {
		name: string;
		label: string;
		/** Said after the label to screen readers, when the label alone is not unique. */
		context?: string;
		value: string;
		error?: string;
		/** Who wrote the stored note and when. */
		meta?: string;
		oninput?: () => void;
	}

	let { name, label, context, value = $bindable(), error, meta, oninput }: Props = $props();
</script>

<!-- No maxlength: it would block editing a long imported text. The schema holds the limit. -->
<div class="field">
	<label for={name}>
		{label}<span class="visually-hidden">{context ? ` ${context}` : ''}</span>
	</label>
	<textarea
		id={name}
		{name}
		rows="4"
		bind:value
		{oninput}
		aria-invalid={error ? 'true' : undefined}
		aria-describedby={[error && `${name}-error`, meta && `${name}-meta`]
			.filter(Boolean)
			.join(' ') || undefined}></textarea>
	{#if meta}<p class="hint" id={`${name}-meta`}>{meta}</p>{/if}
	{#if error}<p class="field-error" id={`${name}-error`}>{error}</p>{/if}
</div>

<style>
	/* Set apart from the button or hint above it, so the label reads with its own box. */
	.field {
		margin-top: var(--space);
	}
</style>
