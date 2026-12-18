/**
 * All user-facing strings, Dutch (nl-NL). Keep every UI string here so another language
 * can be added later. Code, comments and docs stay English.
 */
export const nl = {
	app: {
		name: 'KNHB Statistieken',
		shortName: 'Statistieken',
		description: 'Persoonlijke wedstrijdstatistieken voor een hockeyscheidsrechter.',
		tagline: 'Onofficieel persoonlijk project. Niet verbonden aan of goedgekeurd door de KNHB.'
	},
	home: {
		heading: 'KNHB Statistieken',
		status: 'De app is in opbouw.',
		intro:
			'Straks houd je hier gefloten wedstrijden, cijfers, kaarten en collega-scheidsrechters bij.'
	},
	error: {
		notFound: {
			title: 'Pagina niet gevonden',
			body: 'Deze pagina bestaat niet. Controleer het adres of ga terug naar de startpagina.'
		},
		generic: {
			title: 'Er ging iets mis',
			body: 'De pagina kon niet worden geladen. Probeer het over een minuut opnieuw of ga terug naar de startpagina.'
		},
		backHome: 'Naar de startpagina'
	}
} as const;
