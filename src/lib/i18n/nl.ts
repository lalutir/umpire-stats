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
		import: 'Importeren',
		cards: 'Kaarten',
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
	},
	import: {
		title: 'Importeren',
		heading: 'Feedbackformulieren importeren',
		intro:
			'Kies een of meer PDF-formulieren uit RefAssist. Je ziet eerst een voorbeeld. Pas als je bevestigt wordt er iets opgeslagen.',
		upload: {
			label: 'PDF-bestanden',
			hint: 'Je kunt meerdere bestanden tegelijk kiezen. Elk bestand mag maximaal 2 MB zijn.',
			submit: 'Voorbeeld maken',
			noFiles: 'Kies minstens één PDF-bestand.',
			tooMany: 'Je kunt maximaal {max} bestanden tegelijk uploaden.',
			tooLarge: '{name} is groter dan {mb} MB.',
			tooBig: 'Alle bestanden samen zijn groter dan {mb} MB.',
			failed: 'Het uploaden is niet gelukt. Probeer het opnieuw.',
			unauthorised: 'Je moet ingelogd zijn om dit te doen.'
		},
		recent: {
			heading: 'Eerdere imports',
			none: 'Nog geen imports.',
			open: 'Bekijken',
			filesOne: '1 bestand',
			filesMany: '{count} bestanden'
		},
		cardsLinkNone: 'Alle wedstrijden hebben kaartaantallen.',
		cardsLinkOne: 'Kaartaantallen invullen: 1 wedstrijd',
		cardsLinkMany: 'Kaartaantallen invullen: {count} wedstrijden',
		status: {
			previewed: 'Voorbeeld, nog niet bevestigd',
			applied: 'Geïmporteerd',
			discarded: 'Niet geïmporteerd',
			undone: 'Ongedaan gemaakt'
		},
		run: {
			title: 'Import',
			heading: 'Import van {when}',
			back: 'Terug naar importeren',
			previewIntro: 'Dit is een voorbeeld. Er is nog niets opgeslagen.',
			appliedIntro: 'Deze import is uitgevoerd.',
			discardedIntro:
				'Deze import is niet uitgevoerd. De bestanden zijn wel bewaard als ruwe gegevens.',
			undoneIntro:
				'Deze import is ongedaan gemaakt. De wedstrijden, cijfers en formulieren zijn verborgen, niet verwijderd.',
			totals: 'Samenvatting',
			files: 'Bestanden',
			matches: 'Wedstrijden',
			noMatches: 'Geen enkele wedstrijd wordt aangepast.',
			grade: 'Cijfer',
			confirm: 'Bevestigen en importeren',
			refresh: 'Voorbeeld verversen',
			discard: 'Niet importeren',
			undo: 'Import ongedaan maken',
			undoIntro:
				'Ongedaan maken verbergt wat deze import heeft toegevoegd en zet aangevulde gegevens terug. Teams en personen blijven bestaan.',
			done: 'De import is uitgevoerd.',
			discarded: 'De import is niet uitgevoerd.',
			undoneOne: 'De import is ongedaan gemaakt. 1 wedstrijd is verborgen.',
			undoneMany: 'De import is ongedaan gemaakt. {count} wedstrijden zijn verborgen.',
			alreadyClosed: 'Deze import is al afgerond.',
			staleChoice:
				'Een keuze past niet meer bij het voorbeeld. Ververs het voorbeeld en kies opnieuw.',
			undoBlockedOne: 'Ongedaan maken kan niet: 1 wedstrijd is na de import gewijzigd.',
			undoBlockedMany: 'Ongedaan maken kan niet: {count} wedstrijden zijn na de import gewijzigd.',
			unauthorised: 'Je moet ingelogd zijn om dit te doen.',
			notFound: 'Deze import bestaat niet.'
		},
		totals: {
			matchesCreated: 'Nieuwe wedstrijden',
			matchesExisting: 'Bestaande wedstrijden aangevuld',
			matchesLinked: 'Gekoppeld aan een wedstrijd uit Excel',
			gradesAdded: 'Cijfers toegevoegd',
			gradesReplaced: 'Cijfers vervangen',
			gradesLinked: 'Bestaande cijfers aangevuld met het formulier',
			duplicates: 'Al eerder geïmporteerd',
			skipped: 'Overgeslagen',
			failed: 'Mislukt'
		},
		fileStatus: {
			preview: {
				pending: 'Wacht',
				created: 'Wordt toegevoegd',
				updated: 'Wordt bijgewerkt',
				skipped: 'Wordt overgeslagen',
				duplicate: 'Al eerder geïmporteerd',
				failed: 'Mislukt',
				undone: 'Ongedaan gemaakt'
			},
			done: {
				pending: 'Wacht',
				created: 'Toegevoegd',
				updated: 'Bijgewerkt',
				skipped: 'Overgeslagen',
				duplicate: 'Al eerder geïmporteerd',
				failed: 'Mislukt',
				undone: 'Ongedaan gemaakt'
			}
		},
		source: {
			self: 'Zelf',
			partner: 'Collega',
			coach: 'Scheidsrechterscoach',
			home_team: 'Thuisploeg',
			away_team: 'Bezoekende ploeg',
			unknown: 'Onbekend formulier'
		},
		target: {
			new: 'Nieuwe wedstrijd',
			existing: 'Bestaande wedstrijd, wordt aangevuld',
			linked: 'Gekoppeld aan een wedstrijd uit Excel',
			restored: 'Eerder geïmporteerde wedstrijd, wordt hersteld'
		},
		discipline: { outdoor: 'Veld', indoor: 'Zaal', unknown: 'Veld of zaal onbekend' },
		cardsUnknown: 'Kaarten onbekend: de wedstrijd komt op de lijst met ontbrekende kaarten.',
		reasons: {
			not_a_pdf: 'Dit is geen PDF-bestand.',
			too_many_pages: 'Het bestand heeft te veel pagina’s voor een feedbackformulier.',
			unreadable: 'Het bestand kon niet worden gelezen.',
			no_text:
				'Het bestand bevat geen tekst (een scan?). Alleen PDF’s uit RefAssist met tekst kunnen worden gelezen.',
			unknown_form: 'Dit is geen bekend feedbackformulier.',
			unknown_item: 'Het formulier bevat een onderdeel dat niet wordt herkend.',
			item_set_mismatch: 'De onderdelen van het formulier kloppen niet met dit type formulier.',
			option_missing: 'Bij een onderdeel is geen antwoord geselecteerd.',
			option_ambiguous: 'Bij een onderdeel zijn meerdere antwoorden geselecteerd.',
			mixed_templates: 'De antwoorden komen uit verschillende formulierversies.',
			missing_field: 'Een verplicht veld ontbreekt, bijvoorbeeld de starttijd of een team.',
			invalid_date: 'De datum of tijd in het formulier is ongeldig.',
			already_imported: 'Dit bestand is al eerder geïmporteerd. Er verandert niets.',
			same_file_in_upload: 'Dit bestand zat twee keer in deze upload.',
			same_source_in_upload:
				'Er zit al een formulier van dezelfde bron voor deze wedstrijd in deze upload.',
			grade_differs_kept:
				'De wedstrijd heeft al een ander cijfer van deze bron. Het bestaande cijfer blijft staan.',
			grade_exists: 'De wedstrijd heeft dit cijfer al.',
			write_failed: 'Opslaan is mislukt. Er is niets van deze wedstrijd opgeslagen.',
			unknown: 'Onbekende reden.'
		},
		warnings: {
			discipline_unknown: 'Veld of zaal is onbekend: de accommodatie zegt het niet.',
			discipline_differs: 'Veld of zaal wijkt af van wat al bij de wedstrijd stond.',
			partner_unknown: 'De collega-scheidsrechter is niet bekend.',
			result_shootout:
				'De uitslag heeft een tweede stand tussen haakjes (een shoot-out?). Alleen de eerste stand is opgeslagen.',
			result_unreadable: 'De uitslag is niet te lezen en is niet opgeslagen.',
			author_role_missing: 'Bij de invuller staat geen rol.',
			klasse_missing: 'Er staat geen klasse op het formulier.',
			header_mismatch: 'De formulieren van deze wedstrijd verschillen in: {field}.',
			fields: {
				classLabel: 'klasse',
				poule: 'poule',
				venueName: 'accommodatie',
				hallOrPitch: 'veld of hal',
				homeScore: 'uitslag',
				awayScore: 'uitslag'
			}
		},
		names: {
			heading: 'Namen controleren',
			intro:
				'Staat een naam hieronder met een andere spelling dan een bestaande? Kies dan de bestaande persoon of het bestaande team. Anders wordt er een nieuwe aangemaakt.',
			person: 'Persoon',
			team: 'Team',
			legend: '{kind}: {printed}',
			newOne: 'Nieuw, nog niet bekend',
			candidate: '{name} ({percent}% gelijk)'
		},
		link: {
			heading: 'Koppelen aan een wedstrijd uit Excel',
			intro:
				'Bij deze wedstrijd past mogelijk al een regel uit Excel. Kies alleen een koppeling als je zeker weet dat het dezelfde wedstrijd is. Zonder keuze wordt er een nieuwe wedstrijd aangemaakt.',
			legend: 'Wedstrijd uit Excel',
			newOne: 'Nieuwe wedstrijd aanmaken',
			candidate: 'Excel-wedstrijd {seq}',
			candidateUnnumbered: 'Excel-wedstrijd zonder nummer',
			partner: 'Collega: {partner}',
			partnerMatches: 'Dezelfde collega',
			cards: 'Kaarten in Excel: groen {green}, geel {yellow}, rood {red}',
			compareCaption: 'Cijfers vergeleken',
			result: 'Vergelijking',
			source: 'Bron',
			inExcel: 'Excel',
			inForm: 'Formulier',
			equal: 'Gelijk',
			differs: 'Verschilt',
			noOverlap: 'Er zijn nog geen cijfers van dezelfde bron om te vergelijken.'
		},
		conflict: {
			heading: 'Het cijfer verschilt',
			intro:
				'Deze wedstrijd heeft al een ander cijfer van dezelfde bron. Het bestaande cijfer blijft staan, tenzij je kiest voor vervangen.',
			legend: 'Cijfer {source}',
			existing: 'Bestaand',
			incoming: 'Formulier',
			keep: 'Bestaande cijfer houden',
			replace: 'Vervangen door het formulier'
		}
	},
	cards: {
		title: 'Kaarten ontbreken',
		heading: 'Kaarten ontbreken',
		intro:
			'De feedbackformulieren bevatten geen kaarten. Vul per wedstrijd in hoeveel kaarten je hebt gegeven. Met “Geen kaarten” sla je 0, 0 en 0 op.',
		empty: 'Alle wedstrijden hebben kaartaantallen.',
		remainingOne: '1 wedstrijd.',
		remainingMany: '{total} wedstrijden.',
		remainingPartial: '{shown} van {total} wedstrijden getoond.',
		unknownTeams: 'Teams onbekend',
		green: 'Groen',
		yellow: 'Geel',
		red: 'Rood',
		save: 'Opslaan',
		none: 'Geen kaarten',
		problem: 'Vul voor elke kaartsoort een getal van 0 tot en met 50 in.',
		saved: 'De kaarten zijn opgeslagen.',
		gone: 'Deze wedstrijd bestaat niet meer.',
		unauthorised: 'Je moet ingelogd zijn om dit te doen.',
		next: 'Volgende wedstrijden',
		previous: 'Vorige wedstrijden'
	}
} as const;
