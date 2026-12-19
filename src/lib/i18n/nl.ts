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
	},
	nav: {
		label: 'Hoofdmenu',
		home: 'Start',
		settings: 'Instellingen',
		logout: 'Uitloggen',
		skipToContent: 'Naar de inhoud'
	},
	form: {
		errorSummaryTitle: 'Controleer het formulier'
	},
	login: {
		title: 'Inloggen',
		heading: 'Inloggen',
		intro: 'Dit is een privé-app. Log in met je e-mailadres en wachtwoord.',
		email: 'E-mailadres',
		password: 'Wachtwoord',
		submit: 'Inloggen',
		// One text for every failed password step: wrong password, unknown address, locked account.
		failed: 'Inloggen is niet gelukt. Controleer je gegevens of probeer het later opnieuw.',
		missingFields: 'Vul je e-mailadres en wachtwoord in.',
		secondFactor: {
			title: 'Tweede stap',
			heading: 'Tweede stap',
			intro:
				'Vul de zescijferige code uit je authenticator-app in. Ben je je telefoon kwijt? Gebruik dan een herstelcode.',
			code: 'Code',
			hint: 'Zes cijfers, of een herstelcode zoals ABCDE-FGHJK',
			submit: 'Bevestigen',
			failed: 'Deze code is niet geldig. Wacht op een nieuwe code en probeer het opnieuw.',
			expired: 'Je inlogpoging is verlopen. Begin opnieuw.',
			restart: 'Opnieuw beginnen'
		}
	},
	setup: {
		title: 'Authenticator instellen',
		heading: 'Authenticator instellen',
		intro:
			'Een tweede stap is verplicht. Stel eerst een authenticator-app in, bijvoorbeeld op je telefoon.',
		step1: 'Voeg een account toe in je authenticator-app met deze sleutel.',
		manualKey: 'Handmatige sleutel',
		openApp: 'Open in authenticator-app',
		step2: 'Vul de zescijferige code in die de app laat zien.',
		code: 'Code uit de app',
		submit: 'Bevestigen',
		failed:
			'Deze code is niet geldig of al gebruikt. Wacht op een nieuwe code en probeer het opnieuw.',
		recovery: {
			heading: 'Bewaar je herstelcodes',
			intro:
				'Elke code werkt één keer, als je je telefoon kwijt bent. Je ziet ze alleen nu. Bewaar ze in een wachtwoordmanager.',
			listLabel: 'Herstelcodes',
			done: 'Ik heb ze bewaard, naar de app'
		}
	},
	settings: {
		title: 'Instellingen',
		heading: 'Instellingen',
		sessions: {
			heading: 'Ingelogde apparaten',
			intro:
				'Dit zijn de apparaten die nu zijn ingelogd. Log een apparaat uit als je het niet meer gebruikt.',
			created: 'Ingelogd op',
			lastSeen: 'Laatst gezien',
			// "Dit apparaat" marks the device in use; the button on the other cards must not reuse it.
			current: 'Dit apparaat',
			revoke: 'Apparaat uitloggen',
			revokeOthers: 'Overal elders uitloggen',
			revoked: 'Het apparaat is uitgelogd.',
			revokedOthers: 'Alle andere apparaten zijn uitgelogd.',
			nothingRevoked: 'Er was niets om uit te loggen.',
			none: 'Geen ingelogde apparaten.'
		},
		recovery: {
			heading: 'Herstelcodes',
			remaining: 'Nog bruikbare herstelcodes',
			intro:
				'Maak nieuwe herstelcodes aan. De oude werken daarna niet meer. Je hebt hiervoor een actuele code uit je authenticator-app nodig.',
			code: 'Code uit de app',
			submit: 'Nieuwe herstelcodes maken',
			failed:
				'Deze code is niet geldig of al gebruikt. Wacht op een nieuwe code en probeer het opnieuw.',
			newHeading: 'Je nieuwe herstelcodes',
			newIntro: 'Elke code werkt één keer. Je ziet ze alleen nu. De oude codes werken niet meer.'
		},
		deviceOn: 'op',
		deviceUnknown: 'Onbekend apparaat',
		unauthorised: 'Je moet ingelogd zijn om dit te doen.'
	}
} as const;
