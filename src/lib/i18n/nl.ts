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
			'Straks houd je hier gefloten wedstrijden, cijfers, kaarten en collega-scheidsrechters bij.',
		points: 'Ontwikkelpunten'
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
		backHome: 'Naar de startpagina',
		// Plain text refusals, for requests that are not answered with a page.
		responses: {
			unauthorized: 'Niet ingelogd. Log in en probeer het opnieuw.',
			forbidden: 'Dit verzoek is geweigerd.',
			notFound: 'Niet gevonden.',
			tooLarge: 'Het verzoek is te groot.',
			methodNotAllowed: 'Dit kan niet op dit adres.'
		}
	},
	nav: {
		tournaments: 'Toernooien',
		label: 'Hoofdmenu',
		home: 'Start',
		newMatch: 'Nieuwe wedstrijd',
		matches: 'Wedstrijden',
		stats: 'Statistieken',
		feedback: 'Feedback',
		import: 'Importeren',
		cards: 'Kaarten',
		bulk: 'Bulk bewerken',
		manage: 'Beheer',
		settings: 'Instellingen',
		logout: 'Uitloggen',
		skipToContent: 'Naar de inhoud'
	},
	offline: {
		page: {
			title: 'Geen verbinding',
			body: 'Deze pagina staat niet op dit apparaat. Probeer het opnieuw als je weer verbinding hebt.'
		},
		savedHere: 'Op dit apparaat opgeslagen, wacht op synchronisatie.',
		loginToSync: 'Je sessie is verlopen. Log opnieuw in om te synchroniseren.',
		login: 'Inloggen',
		heading: 'Op dit apparaat',
		pendingOne: '1 wedstrijd wacht op synchronisatie.',
		pendingMany: '{count} wedstrijden wachten op synchronisatie.',
		failedOne: '1 wedstrijd kon niet worden gesynchroniseerd.',
		failedMany: '{count} wedstrijden konden niet worden gesynchroniseerd.',
		synced: 'Alles is gesynchroniseerd.',
		waiting: 'Wacht op synchronisatie',
		failed: 'Niet gesynchroniseerd: {reason}',
		edit: 'Aanpassen',
		discard: 'Verwijderen van dit apparaat',
		discardConfirm:
			'Deze invoer is nog niet op de server. Weet je zeker dat je die niet meer wilt versturen?',
		syncNow: 'Nu synchroniseren',
		syncing: 'Bezig met synchroniseren…',
		retrying: 'Nog niet gelukt, wordt automatisch opnieuw geprobeerd',
		saving: 'Bezig met opslaan…',
		logoutUnsynced:
			'Er staat nog invoer op dit apparaat die niet is gesynchroniseerd. Die blijft bewaard en wordt verstuurd nadat je weer inlogt. Toch uitloggen?',
		logoutOffline:
			'Geen verbinding: je sessie is nog niet beëindigd. De opgeslagen pagina’s zijn van dit apparaat gewist. Log uit zodra je weer verbinding hebt.',
		update: 'Er is een nieuwe versie van de app.',
		updateNow: 'Nu bijwerken',
		updateOffline: 'Bijwerken kan zodra je weer verbinding hebt.'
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
		backup: {
			heading: 'Back-up',
			intro: 'De server bewaart elke dag een kopie van de database op zijn eigen schijf.',
			last: 'Laatste lokale back-up',
			none: 'Let op: er is nog geen back-up op de server. Download een export en kijk in de logbestanden van de server.',
			stale:
				'Let op: de laatste back-up is ouder dan gisteren. Download een export en kijk in de logbestanden van de server.',
			export: 'Alle gegevens exporteren'
		},
		deviceOn: 'op',
		deviceUnknown: 'Onbekend apparaat',
		unauthorised: 'Je moet ingelogd zijn om dit te doen.'
	},
	dataExport: {
		title: 'Exporteren',
		heading: 'Alle gegevens exporteren',
		intro: 'Je downloadt één ZIP-bestand met al je gegevens, ook wat verwijderd is.',
		contents: [
			'Een CSV-bestand per tabel, inclusief de wijzigingsgeschiedenis en de importregels.',
			'Eén JSON-bestand met alles.',
			'De geïmporteerde originele bestanden (PDF en Excel).',
			'Een overzicht (manifest.json) met het aantal rijen en een controlegetal (SHA-256) per bestand.'
		],
		secrets:
			'Wachtwoorden, de sleutel van je authenticator-app, herstelcodes en sessiesleutels zitten er niet in.',
		personal:
			'Het bestand bevat persoonsgegevens van jou en anderen en is niet versleuteld. Bewaar het veilig.',
		submit: 'ZIP downloaden',
		wait: 'De download start vanzelf. Dat kan even duren.',
		failed:
			'De export is niet gemaakt. Probeer het opnieuw of kijk in de logbestanden van de server.',
		back: 'Terug naar instellingen'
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
		noteConflict: {
			heading: 'Andere feedbacknotitie',
			intro:
				'Je hebt deze notitie zelf aangepast en het formulier zegt iets anders. Jouw tekst blijft staan, tenzij je voor vervangen kiest.',
			legend: 'Feedbacknotitie {source}',
			existing: 'Nu opgeslagen:',
			incoming: 'In het formulier:',
			cleared: 'Je hebt deze notitie leeggemaakt.',
			keep: 'Mijn tekst houden',
			replace: 'Vervangen door de tekst van het formulier'
		},
		totals: {
			matchesCreated: 'Nieuwe wedstrijden',
			matchesExisting: 'Bestaande wedstrijden aangevuld',
			matchesLinked: 'Gekoppeld aan een bestaande wedstrijd',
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
			linked: 'Gekoppeld aan een bestaande wedstrijd',
			restored: 'Eerder geïmporteerde wedstrijd, wordt hersteld'
		},
		discipline: { outdoor: 'Veld', indoor: 'Zaal', unknown: 'Veld of zaal onbekend' },
		cardsUnknown: 'Kaarten onbekend: de wedstrijd komt op de lijst met ontbrekende kaarten.',
		competitionSplit: 'Competitie: {competition}. Ronde: {round}.',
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
				'Staat een naam hieronder met een andere spelling dan een bestaande? Kies dan de bestaande persoon of het bestaande team, anders wordt er een nieuwe aangemaakt. Past een volledige naam bij precies één persoon die alleen met voorletter bekend is, dan is die al gekozen: controleer dat.',
			person: 'Persoon',
			team: 'Team',
			legend: '{kind}: {printed}',
			newOne: 'Nieuw, nog niet bekend',
			candidate: '{name} ({percent}% gelijk)'
		},
		link: {
			heading: 'Koppelen aan een bestaande wedstrijd',
			intro:
				'Deze wedstrijd staat er mogelijk al, uit Excel of zelf ingevoerd. Kies alleen een koppeling als je zeker weet dat het dezelfde wedstrijd is. Zonder keuze wordt er een nieuwe wedstrijd aangemaakt.',
			legend: 'Bestaande wedstrijd',
			newOne: 'Nieuwe wedstrijd aanmaken',
			candidate: 'Bestaande wedstrijd {seq}',
			candidateUnnumbered: 'Bestaande wedstrijd zonder nummer',
			partner: 'Collega: {partner}',
			partnerMatches: 'Dezelfde collega',
			cards: 'Opgeslagen kaarten: groen {green}, geel {yellow}, rood {red}',
			compareCaption: 'Cijfers vergeleken',
			result: 'Vergelijking',
			source: 'Bron',
			inStored: 'Opgeslagen',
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
	importReport: {
		title: 'Toernooirapport',
		heading: 'Toernooirapport importeren',
		linkFromImport: 'Toernooirapport importeren (World Masters Hockey)',
		intro:
			'Kies het PDF-rapport van een toernooi (Performance Report). De wedstrijden die je als U1 of U2 floot krijgen hun datum en de geschreven feedback komt bij alle wedstrijden van dat toernooi. Het cijfer uit het rapport wordt niet overgenomen. Je ziet eerst een voorbeeld.',
		upload: {
			label: 'PDF-rapport',
			hint: 'Eén bestand van maximaal {mb} MB.',
			submit: 'Voorbeeld maken',
			unauthorised: 'Je moet ingelogd zijn om dit te doen.'
		},
		errors: {
			no_file: 'Kies een PDF-bestand.',
			not_a_pdf: 'Dit is geen PDF-bestand.',
			too_large: 'Het bestand is groter dan {mb} MB.',
			unreadable: 'Het bestand kon niet worden gelezen.',
			not_a_report: 'Dit is geen toernooirapport met een lijst van wedstrijden.'
		},
		recent: {
			heading: 'Eerdere rapporten',
			none: 'Nog geen rapporten.',
			open: 'Bekijken',
			rows: 'Regels in het rapport: {count}'
		},
		run: {
			back: 'Terug naar toernooirapport importeren',
			previewIntro: 'Dit is een voorbeeld. Er is nog niets opgeslagen.',
			appliedIntro: 'Deze import is uitgevoerd.',
			discardedIntro: 'Deze import is niet uitgevoerd.',
			undoneIntro:
				'Deze import is ongedaan gemaakt. Ingevulde gegevens en notities zijn teruggezet.',
			changeHint: 'Heb je iets veranderd? Ververs dan eerst het voorbeeld.',
			nothingNew: 'Er viel niets nieuws te importeren. Er is niets veranderd.',
			undoIntro:
				'Ongedaan maken haalt de ingevulde datums, tijden en uitslagen weer weg en zet de notities terug.',
			undone: 'De import is ongedaan gemaakt.'
		},
		totals: {
			heading: 'Samenvatting',
			dated: 'Datums ingevuld',
			updated: 'Wedstrijden bijgewerkt',
			notes: 'Notities toegevoegd of vervangen',
			reserve: 'Niet als U1 of U2',
			unlinked: 'Zonder wedstrijd'
		},
		report: {
			heading: 'Rapport',
			event: 'Toernooi',
			location: 'Plaats',
			dates: 'Data',
			enteredBy: 'Ingevoerd door',
			feedback: 'Feedback in het rapport',
			noFeedback: 'Het rapport bevat geen geschreven feedback.'
		},
		grade: {
			heading: 'Cijfer',
			mark: 'In het rapport staat {mark}. Dat cijfer wordt niet overgenomen.',
			stored: 'Toernooicijfer in de app voor {competition} ({season}): {score}.',
			none: 'Voor {competition} ({season}) staat nog geen toernooicijfer in de app. Je kunt het invullen bij een van de wedstrijden.'
		},
		rows: {
			heading: 'Wedstrijden als U1 of U2',
			none: 'Het rapport heeft geen wedstrijden als U1 of U2.',
			others: 'Andere rollen, niet geïmporteerd ({count})',
			facts: '{competition} · {match} · {role}',
			result: 'Uitslag: {result}',
			match: 'Wedstrijd in de app',
			skip: 'Niet importeren',
			noChoices:
				'Geen passende internationale wedstrijd gevonden. Voeg de wedstrijd eerst toe, of importeer eerst het Excel-bestand.',
			fills: 'Wordt ingevuld: {fields}.',
			filled: 'Ingevuld: {fields}.',
			date: 'datum {value}',
			time: 'starttijd {value}',
			score: 'uitslag {value}',
			noDate: 'geen datum',
			open: 'Wedstrijd bekijken'
		},
		reasons: {
			reserve: 'Geen U1 of U2.',
			not_linked: 'Niet aan een wedstrijd gekoppeld.',
			match_taken: 'Die wedstrijd is al aan een andere regel gekoppeld.',
			date_differs: 'De wedstrijd heeft al een andere datum ({date}). Er wordt niets ingevuld.',
			unchanged: 'Er verandert niets aan deze wedstrijd.'
		},
		notes: {
			heading: 'Feedbacknotities',
			intro:
				'De feedback wordt de notitie van de scheidsrechterscoach bij alle wedstrijden van hetzelfde toernooi.',
			preview: {
				added: 'Wordt toegevoegd',
				unchanged: 'Staat er al',
				kept: 'De bestaande notitie blijft staan',
				replaced: 'Wordt vervangen'
			},
			done: {
				added: 'Toegevoegd',
				unchanged: 'Stond er al',
				kept: 'De bestaande notitie is blijven staan',
				replaced: 'Vervangen'
			},
			existing: 'Nu opgeslagen:',
			cleared: 'Je hebt deze notitie leeggemaakt.',
			replace: 'Vervangen door de feedback uit het rapport'
		}
	},
	importRefassist: {
		title: 'RefAssist importeren',
		heading: 'Aanwijzingen uit RefAssist importeren',
		intro:
			'Open in RefAssist je aanwijzingen, sla de pagina op (Opslaan als, .htm) en kies dat bestand. Je ziet eerst een voorbeeld. Pas als je bevestigt wordt er iets opgeslagen. Het bestand zelf wordt niet bewaard.',
		linkFromImport: 'Aanwijzingen uit RefAssist importeren',
		errors: {
			no_file: 'Kies een opgeslagen pagina (.htm).',
			not_html: 'Dit is geen opgeslagen webpagina (.htm of .html).',
			too_large: 'Het bestand is groter dan {mb} MB of bevat te veel kaarten.',
			no_cards:
				'Er staan geen aanwijzingen op deze pagina. Sla de pagina met je aanwijzingen op en probeer opnieuw.'
		},
		upload: {
			label: 'Opgeslagen pagina',
			hint: 'Eén .htm-bestand van maximaal {mb} MB.',
			submit: 'Voorbeeld maken',
			unauthorised: 'Je moet ingelogd zijn om te uploaden.'
		},
		recent: {
			heading: 'Eerdere imports',
			none: 'Nog geen imports.',
			open: 'Bekijken',
			cards: 'Kaarten op de pagina: {count}'
		},
		run: {
			back: 'Terug naar RefAssist importeren',
			previewIntro: 'Dit is een voorbeeld. Er is nog niets opgeslagen.',
			appliedIntro: 'Deze import is uitgevoerd.',
			discardedIntro: 'Deze import is niet uitgevoerd.',
			undoneIntro:
				'Deze import is ongedaan gemaakt. De wedstrijden zijn verborgen, niet verwijderd.',
			totals: 'Samenvatting',
			nothingNew: 'Er is niets veranderd.',
			changeHint: 'Ververs het voorbeeld na een wijziging, dan zie je wat er gaat gebeuren.',
			undoIntro:
				'Ongedaan maken verbergt de wedstrijden die deze import heeft aangemaakt en zet gewijzigde gegevens terug. Ook personen die deze import toevoegde en die bij geen andere wedstrijd staan, worden verborgen. Teams en competities blijven bestaan.'
		},
		totals: {
			created: 'Nieuw',
			updated: 'Bijgewerkt',
			unchanged: 'Ongewijzigd',
			different: 'Met verschillen die blijven staan',
			skipped: 'Niet geïmporteerd',
			failed: 'Mislukt',
			cancelled: 'Op afgelast gezet'
		},
		splits: {
			heading: 'Competitie en ronde',
			intro: 'Zo wordt de tekst van RefAssist verdeeld. Pas aan wat niet klopt.',
			legend: '{text} (kaarten: {count})',
			tournament: 'Toernooi: {name}',
			competition: 'Competitie',
			round: 'Ronde (leeg als er geen is)'
		},
		competitions: {
			heading: 'Nieuwe competities',
			intro: 'Kies voor elke nieuwe competitie het niveau van organisatie.',
			label: '{name} ({season})'
		},
		decisions: {
			heading: 'Te controleren wedstrijden',
			include: 'Toch importeren',
			apply: 'Deze wijzigingen overnemen',
			differs: 'Deze gegevens verschillen van de wedstrijd:',
			diff: '{field}: nu {before}, in RefAssist {after}',
			empty: 'niets',
			linkLegend: 'Bij welke wedstrijd hoort deze kaart?',
			linkNew: 'Nieuwe wedstrijd aanmaken',
			fixture: 'Bestaande wedstrijd: {title}',
			excel: 'Wedstrijd uit Excel {seq}: {title}',
			ambiguous: 'Meer dan een bestaande wedstrijd past. Kies er een, anders gebeurt er niets.',
			noDate: 'geen datum',
			unknownTeams: 'teams onbekend'
		},
		diffFields: {
			date: 'Datum en tijd',
			venue: 'Accommodatie',
			round: 'Ronde',
			status: 'Status',
			home: 'Thuisteam',
			away: 'Uitteam',
			partner: 'Collega',
			discipline: 'Veld of zaal',
			role: 'Rol'
		},
		missing: {
			heading: 'Niet meer op de pagina',
			intro:
				'Deze geplande wedstrijden staan niet op de pagina. RefAssist toont een geannuleerde aanwijzing niet meer, maar een niet volledig opgeslagen pagina ziet er net zo uit. Vink alleen aan wat echt is afgelast.',
			cancel: 'Afgelast: {title}',
			done: 'Op afgelast gezet:'
		},
		tournaments: {
			heading: 'Toernooien',
			intro:
				'Toernooikaarten worden niet als wedstrijd geïmporteerd. Ze geven alleen de naam van een toernooi aan de wedstrijden op die datums.',
			line: '{title} ({from} t/m {to})',
			noDates: '{title} (zonder datums)'
		},
		problems: { heading: 'Mislukte kaarten', card: 'Kaart {row}' },
		rows: {
			heading: 'Alle wedstrijdkaarten ({count})',
			show: 'Toon alle kaarten',
			none: 'Geen wedstrijdkaarten.',
			date: 'Datum',
			teams: 'Teams',
			partner: 'Collega',
			role: 'Rol',
			competition: 'Competitie',
			round: 'Ronde',
			status: 'Gevolg',
			open: 'Wedstrijd openen'
		},
		rowStatus: {
			preview: {
				pending: 'Wacht',
				created: 'Wordt toegevoegd',
				updated: 'Wordt bijgewerkt',
				skipped: 'Verandert niet',
				duplicate: 'Verandert niet',
				failed: 'Mislukt',
				undone: 'Ongedaan gemaakt'
			},
			done: {
				pending: 'Wacht',
				created: 'Toegevoegd',
				updated: 'Bijgewerkt',
				skipped: 'Niet veranderd',
				duplicate: 'Niet veranderd',
				failed: 'Mislukt',
				undone: 'Ongedaan gemaakt'
			}
		},
		matchStatus: { played: 'Gespeeld', scheduled: 'Gepland', cancelled: 'Afgelast' },
		reasons: {
			unchanged: 'Ongewijzigd.',
			differences: 'Verschillen blijven staan.',
			reserve: 'Reserve-aanwijzing: wordt niet geïmporteerd.',
			unknown_role: 'Onbekende rol: wordt niet geïmporteerd.',
			flagged:
				'Op de kaart staat iets dat niet wordt herkend (mogelijk afgelast): wordt niet geïmporteerd. Controleer de kaart in RefAssist.',
			ambiguous: 'Meer dan een bestaande wedstrijd past.',
			deleted: 'De wedstrijd is verwijderd en blijft verwijderd.',
			write_failed: 'Opslaan is mislukt. Er is niets van deze kaart opgeslagen.',
			no_id: 'De kaart heeft geen wedstrijdnummer.',
			no_teams: 'De teams ontbreken op de kaart.',
			no_date: 'De datum ontbreekt of is niet te lezen.',
			duplicate_card: 'Deze wedstrijd staat twee keer op de pagina.',
			unknown: 'Onbekende reden.'
		},
		flags: {
			time_unknown: 'De aanvangstijd is niet te lezen.',
			unknown_role: 'De rol is niet herkend.',
			discipline_unknown: 'Veld of zaal is onbekend.',
			unknown_marker:
				'Op de kaart staat iets dat niet wordt herkend. Controleer de kaart in RefAssist.',
			unknown: 'Onbekende opmerking.'
		}
	},
	cupSplit: {
		title: 'Bekerrondes splitsen',
		heading: 'Ronde uit de competitienaam halen',
		intro:
			'Eerdere PDF-imports maakten een competitie per bekerronde. Hier verplaats je die wedstrijden naar een competitie en zet je de ronde bij de wedstrijd.',
		warning:
			'Elke verplaatste wedstrijd krijgt een nieuwe versie. Een eerdere import van die wedstrijden kan daarna niet meer ongedaan worden gemaakt.',
		none: 'Er zijn geen competities om te splitsen.',
		link: 'Bekerrondes uit competitienamen halen',
		back: 'Alle competities',
		group: '{name} ({season}), wedstrijden: {count}',
		noSuggestion:
			'Geen voorstel. Vul een naam en een ronde in om te verplaatsen, of laat beide leeg.',
		competition: 'Nieuwe competitienaam',
		round: 'Ronde',
		submit: 'Verplaatsen',
		done: 'Verplaatst. Gewijzigde wedstrijden: {count}.',
		countChanged: 'De wedstrijden zijn veranderd sinds je de pagina opende. Controleer opnieuw.',
		nothing: 'Er is niets verplaatst. Vul bij minstens een competitie een naam en een ronde in.',
		invalid: 'Een naam is te lang.'
	},
	importExcel: {
		title: 'Excel importeren',
		heading: 'Excel-sheet importeren',
		intro:
			'Kies je Excel-bestand (.xlsx) met het blad Nationaal, Internationaal of allebei. Je ziet eerst een voorbeeld. Pas als je bevestigt wordt er iets opgeslagen.',
		linkFromImport: 'Excel-sheet importeren',
		linkToForms: 'Feedbackformulieren (PDF) importeren',
		bulkLink: 'Veld of zaal en competitie instellen voor meerdere wedstrijden',
		upload: {
			label: 'Excel-bestand',
			hint: 'Eén .xlsx-bestand van maximaal {mb} MB, zonder macro’s.',
			submit: 'Voorbeeld maken',
			noFile: 'Kies een Excel-bestand (.xlsx).',
			tooLarge: 'Het bestand is groter dan {mb} MB.',
			unauthorised: 'Je moet ingelogd zijn om dit te doen.'
		},
		errors: {
			no_file: 'Kies een Excel-bestand (.xlsx).',
			not_xlsx: 'Dit is geen Excel-bestand. Kies een bestand met de extensie .xlsx.',
			too_large: 'Het bestand is groter dan {mb} MB.',
			bad_zip: 'Het bestand is beschadigd of is geen Excel-bestand.',
			unsupported_zip:
				'Dit bestand gebruikt een opslagvorm die niet wordt ondersteund, bijvoorbeeld versleuteling. Sla het opnieuw op als gewoon .xlsx-bestand.',
			too_many_entries: 'Het bestand bevat te veel onderdelen voor een Excel-bestand.',
			too_big_unpacked: 'Het bestand is uitgepakt veel te groot (meer dan {mb} MB).',
			bad_entry: 'Het bestand is beschadigd en kan niet worden gelezen.',
			macros: 'Dit bestand bevat macro’s. Sla het op als .xlsx zonder macro’s.',
			xml_invalid: 'Een blad in het bestand kon niet worden gelezen.',
			doctype: 'Het bestand bevat een niet-toegestaan onderdeel en wordt niet gelezen.',
			not_a_workbook: 'Dit bestand is geen Excel-werkmap.',
			too_many_rows: 'Een blad heeft meer dan {max} rijen.',
			too_many_columns: 'Een blad heeft meer dan {max} kolommen.',
			missing_sheet: 'In het bestand staat geen blad Nationaal of Internationaal.',
			missing_column: 'In het bestand ontbreekt een kolom ({detail}).',
			no_rows: 'Er staan geen wedstrijden in het blad Nationaal of Internationaal.',
			unknown: 'Het bestand kon niet worden gelezen.'
		},
		recent: {
			heading: 'Eerdere Excel-imports',
			none: 'Nog geen Excel-imports.',
			open: 'Bekijken',
			rowsOne: '1 rij',
			rowsMany: '{count} rijen'
		},
		scope: { national: 'Nationaal', international: 'Internationaal' },
		run: {
			title: 'Excel-import',
			heading: 'Excel-import van {when}',
			back: 'Terug naar Excel importeren',
			previewIntro: 'Dit is een voorbeeld. Er is nog niets opgeslagen.',
			appliedIntro: 'Deze import is uitgevoerd.',
			discardedIntro:
				'Deze import is niet uitgevoerd. Het bestand en de rijen zijn wel bewaard als ruwe gegevens.',
			undoneIntro:
				'Deze import is ongedaan gemaakt. De wedstrijden en cijfers zijn verborgen, niet verwijderd.',
			nothingNew: 'Er was niets nieuws: alles uit dit bestand stond er al.',
			totals: 'Samenvatting',
			warnings: 'Let op',
			report: 'Controle tegen de Totaal-bladen bekijken',
			bulk: 'Veld of zaal en competitie instellen voor meerdere wedstrijden',
			undoIntro:
				'Ongedaan maken verbergt wat deze import heeft toegevoegd en zet aangevulde gegevens terug. Personen blijven bestaan. Het lukt niet meer als een van de wedstrijden daarna is gewijzigd.'
		},
		totals: {
			rows: 'Rijen met een wedstrijd',
			created: 'Nieuwe wedstrijden',
			updated: 'Bijgewerkte wedstrijden',
			unchanged: 'Ongewijzigd',
			failed: 'Mislukt',
			linked: 'Gekoppeld aan een wedstrijd uit de formulieren',
			shifted: 'Vastgehouden (mogelijk verschoven)',
			gradesAdded: 'Cijfers toegevoegd',
			gradesChanged: 'Cijfers gewijzigd',
			tournamentGrades: 'Nieuwe toernooicijfers',
			needsDecision: 'Rijen en namen met een keuze'
		},
		warningTexts: {
			sheet_absent:
				'Het blad {sheet} staat niet in het bestand en wordt overgeslagen. Wedstrijden die er al zijn, blijven zoals ze zijn. Staat het blad er wel, maar onder een andere naam? Noem het dan {sheet} en upload opnieuw.',
			many_changes:
				'{scope} {season}: {changed} van de {total} bekende rijen veranderen. Is er een rij ingevoegd of verwijderd? Dan zijn de nummers verschoven. Controleer het voorbeeld goed voordat je bevestigt.',
			similar_names:
				'Twee nieuwe namen lijken op elkaar: {a} en {b}. Is dat een typfout? Kies dan niet bevestigen, verbeter de sheet en upload opnieuw.',
			tournament_failed:
				'Het toernooicijfer van {competition} ({season}) kon niet worden opgeslagen.',
			unknown: 'Onbekende waarschuwing.'
		},
		decisions: {
			heading: 'Rijen met een keuze',
			intro:
				'Bij deze rijen kun je kiezen wat er gebeurt. Doe je niets, dan geldt de veilige keuze: de bestaande gegevens blijven staan.',
			rowLabel: '{sheet}, rij {row} ({season}, nummer {seq})',
			autoHeading: 'Gekoppeld aan wedstrijden uit de formulieren',
			autoSummary: 'Rijen die automatisch aan een wedstrijd zijn gekoppeld ({count})',
			partner: 'Collega2: {partner}',
			shifted: {
				intro:
					'Onder dit nummer stond eerst een andere collega ({existing}). In de sheet staat nu {sheet}. Is er een rij ingevoegd of verwijderd, dan zijn de nummers verschoven.',
				legend: 'Wat moet er met deze rij gebeuren?',
				keep: 'De bestaande wedstrijd laten zoals hij is',
				apply: 'De wedstrijd toch bijwerken met de gegevens uit de sheet'
			},
			link: {
				intro:
					'Deze rij past mogelijk bij een wedstrijd uit de feedbackformulieren. Bij een koppeling krijgt die wedstrijd alleen de kaarten en de cijfers die hij nog mist. Zonder koppeling wordt er een nieuwe wedstrijd aangemaakt.',
				legend: 'Koppelen aan een wedstrijd?',
				newOne: 'Een nieuwe wedstrijd aanmaken',
				strict: 'Zelfde collega, cijfers komen overeen',
				near: 'Zelfde seizoen en collega, cijfers niet vergelijkbaar',
				noDate: 'Datum onbekend',
				unknownTeams: 'Teams onbekend',
				cards: 'Kaarten bij die wedstrijd: groen {green}, geel {yellow}, rood {red}',
				inSheet: 'Excel',
				inMatch: 'Wedstrijd',
				equal: 'Gelijk',
				differs: 'Verschilt',
				noOverlap: 'Er zijn geen cijfers van dezelfde bron om te vergelijken.'
			}
		},
		diffs: {
			heading: 'Wijzigingen',
			line: '{field}: {before} wordt {after}',
			empty: 'leeg'
		},
		fields: {
			cards_green: 'Groene kaarten',
			cards_yellow: 'Gele kaarten',
			cards_red: 'Rode kaarten',
			legacy: 'Cijfer in Excel',
			home_country: 'Land thuis',
			away_country: 'Land uit',
			category: 'Categorie',
			competition: 'Competitie',
			partner: 'Collega2',
			grade_self: 'Cijfer Zelf',
			grade_partner: 'Cijfer Collega',
			grade_coach: 'Cijfer Scheidsrechterscoach',
			grade_home_team: 'Cijfer Thuisploeg',
			grade_away_team: 'Cijfer Bezoekende ploeg'
		},
		cardColours: { green: 'groen', yellow: 'geel', red: 'rood' },
		flags: {
			grade_error: 'Cijfer {source}: de cel bevat een fout. Het cijfer is niet geïmporteerd.',
			grade_not_a_number:
				'Cijfer {source}: de cel bevat geen getal. Het cijfer is niet geïmporteerd.',
			grade_out_of_range:
				'Cijfer {source}: geen cijfer tussen 1 en 10. Het cijfer is niet geïmporteerd.',
			formula_unrecognised:
				'Cijfer {source}: de formule is niet herkend. Alleen het cijfer is geïmporteerd.',
			unknown_divider:
				'Cijfer {source}: onbekende deler in de formule. Alleen het cijfer is geïmporteerd, zonder formuliergegevens.',
			formula_cached_differs:
				'Cijfer {source}: de formule geeft een ander getal dan Excel toont. Het getal uit Excel is gebruikt, zonder formuliergegevens.',
			item_count:
				'Cijfer {source}: het aantal onderdelen in de formule klopt niet. Alleen het cijfer is geïmporteerd.',
			item_out_of_range:
				'Cijfer {source}: een onderdeel ligt buiten de schaal. Alleen het cijfer is geïmporteerd.',
			raw_out_of_range:
				'Cijfer {source}: het totaal ligt boven het maximum van het formulier. Alleen het cijfer is geïmporteerd.',
			cards_missing: 'Kaarten {colour}: de cel is leeg. Het aantal blijft onbekend.',
			cards_invalid:
				'Kaarten {colour}: geen geheel getal van 0 tot en met 50. Het aantal blijft onbekend.',
			cijfer_invalid: 'Het cijfer in de kolom Cijfer is geen geldig cijfer.',
			cijfer_not_reproducible:
				'Het ingetypte cijfer in de kolom Cijfer is niet het gemiddelde van de cijfers op deze regel.',
			kept_differs:
				'{field}: de sheet wijkt af van wat al is opgeslagen. De opgeslagen waarde blijft.',
			kept_blank: '{field}: de cel in de sheet is leeg. De opgeslagen waarde blijft.',
			linked_deleted:
				'De gekoppelde wedstrijd is verwijderd. Van deze rij is niets opgeslagen. Zet de wedstrijd terug om de rij weer bij te werken.',
			unknown: 'Onbekende opmerking.'
		},
		reasons: {
			no_season: 'Boven deze rij staat geen seizoen.',
			bad_season: 'Het seizoen in deze rij is niet te lezen (verwacht: 2024/2025).',
			not_a_match_row: 'Deze rij is geen wedstrijd: er staat geen nummer en geen collega.',
			bad_seq: 'Het nummer in deze rij is geen heel getal van 1 tot en met 100.000.',
			no_content: 'Deze rij heeft alleen een nummer en verder geen gegevens.',
			write_failed: 'Opslaan is mislukt. Er is niets van deze rij opgeslagen.',
			unchanged: 'Ongewijzigd: de wedstrijd heeft al deze gegevens.',
			shifted_kept: 'Vastgehouden: de collega wijkt af. Kies hierboven wat er moet gebeuren.',
			linked_deleted: 'De gekoppelde wedstrijd is verwijderd. Er is niets opgeslagen.',
			unknown: 'Onbekende reden.'
		},
		rowStatus: {
			preview: {
				pending: 'Wacht',
				created: 'Wordt toegevoegd',
				updated: 'Wordt bijgewerkt',
				skipped: 'Ongewijzigd',
				held: 'Vastgehouden',
				failed: 'Mislukt',
				undone: 'Ongedaan gemaakt'
			},
			done: {
				pending: 'Wacht',
				created: 'Toegevoegd',
				updated: 'Bijgewerkt',
				skipped: 'Ongewijzigd',
				held: 'Vastgehouden',
				failed: 'Mislukt',
				undone: 'Ongedaan gemaakt'
			}
		},
		target: {
			new: 'Nieuwe wedstrijd',
			own: 'Eerder uit Excel geïmporteerde wedstrijd',
			linked: 'Gekoppeld aan een wedstrijd uit de formulieren',
			restored: 'Eerder geïmporteerde wedstrijd, wordt hersteld'
		},
		tournaments: {
			heading: 'Toernooicijfers',
			intro:
				'Staat bij een internationaal toernooi op alle regels hetzelfde ingetypte cijfer, dan wordt dat één toernooicijfer. Er komt dan geen cijfer per wedstrijd.',
			line: '{competition} ({season}), {rows} regels',
			created: 'Nieuw toernooicijfer: {score}',
			unchanged: 'Toernooicijfer {score} stond er al',
			differs: 'Er staat al een ander toernooicijfer ({existing}). Dat blijft staan.',
			mixed: 'De regels hebben verschillende cijfers: er komt geen toernooicijfer.',
			none: 'Geen toernooicijfer.'
		},
		problems: {
			heading: 'Rijen die niet zijn geïmporteerd',
			none: 'Alle rijen zijn gelezen.'
		},
		notes: {
			heading: 'Opmerkingen bij rijen',
			summary: 'Opmerkingen tonen ({count} rijen)',
			intro: 'Dit zijn dingen die in de sheet opvielen. De rest van de rij is wel geïmporteerd.',
			rowLabel: '{sheet}, rij {row}'
		},
		rows: {
			heading: 'Alle rijen ({count})',
			show: 'Alle rijen tonen',
			caption: 'Alle rijen van de sheet met hun status',
			seq: 'Nummer',
			partner: 'Collega2',
			grades: 'Cijfers',
			status: 'Status',
			none: 'Geen wedstrijden gevonden.',
			unknownPartner: 'onbekend'
		}
	},
	verify: {
		title: 'Controle van de Excel-import',
		heading: 'Controle tegen de Totaal-bladen',
		intro:
			'De getallen zijn opnieuw uitgerekend uit de database, voor de wedstrijden van deze import, en vergeleken met wat de Totaal-bladen in het bestand lieten zien.',
		back: 'Terug naar de import',
		notApplied: 'Een controle kan alleen voor een uitgevoerde import.',
		summaryHeading: 'Samenvatting',
		status: {
			ok: 'Gelijk',
			differs: 'Verschilt',
			known_exception: 'Bekende uitzondering',
			not_found: 'Niet gevonden in het Totaal-blad'
		},
		scope: { national: 'Nationaal', international: 'Internationaal' },
		matches: '{count} wedstrijden in de database',
		noTotals: 'In het bestand staat geen Totaal-blad voor dit deel.',
		columns: {
			sheet: 'Totaal-blad',
			computed: 'Berekend',
			cell: 'Cel',
			status: 'Uitkomst'
		},
		checksCaption: 'Vergelijking per onderdeel',
		metrics: {
			matches: 'Aantal wedstrijden',
			cards_green: 'Groene kaarten',
			cards_yellow: 'Gele kaarten',
			cards_red: 'Rode kaarten',
			cijfer: 'Gemiddeld cijfer (kolom Cijfer)',
			grade_self: 'Gemiddeld cijfer Zelf',
			grade_partner: 'Gemiddeld cijfer Collega',
			grade_coach: 'Gemiddeld cijfer Scheidsrechterscoach',
			grade_home_team: 'Gemiddeld cijfer Thuisploeg',
			grade_away_team: 'Gemiddeld cijfer Bezoekende ploeg'
		},
		empty: 'leeg',
		rangeNote:
			'De formule in {cell} telt alleen {range}. Uit die rijen komt {reproduced}. Alle rijen samen geven {computed}.',
		rangeDiffers:
			'De formule in {cell} telt alleen {range}. Uit die rijen komt {reproduced}, maar het blad toont {sheet}.',
		partners: {
			heading: 'Aantal wedstrijden per collega',
			caption: 'Wedstrijden per collega, vergeleken met de draaitabel',
			none: 'In het Totaal-blad is geen tabel per collega gevonden.'
		},
		exceptions: {
			heading: 'Bekende uitzonderingen',
			hardCodedRange:
				'Een formule telt een vast bereik dat eindigt voor de laatste rijen, bijvoorbeeld =GEMIDDELDE(Nationaal!B3:B21). Het blad is dan niet fout, maar telt de nieuwste rijen niet mee. Het getal is nagerekend uit de rijen die wel meetellen.',
			blankPartner:
				'In de tabel per collega staat een regel “(blank)” voor wedstrijden zonder collega. Die regel wordt niet vergeleken.',
			tournamentWeighting:
				'In het Totaal-blad weegt elke wedstrijd mee, ook als een toernooi één cijfer heeft. Het gemiddelde van de toernooicijfers, elk één keer geteld, is {value}. Het blad toont {sheet}.',
			tournamentWeightingNoSheet:
				'In het Totaal-blad weegt elke wedstrijd mee, ook als een toernooi één cijfer heeft. Het gemiddelde van de toernooicijfers, elk één keer geteld, is {value}.'
		}
	},
	bulk: {
		title: 'Wedstrijden bulk bewerken',
		heading: 'Veld of zaal en competitie instellen',
		intro:
			'De Excel-import kent het veld of de zaal en de competitie niet. Kies hier meerdere wedstrijden en stel die in één keer in. Elke wijziging wordt als nieuwe versie van de wedstrijd bewaard.',
		filter: {
			heading: 'Filter',
			season: 'Seizoen',
			allSeasons: 'Alle seizoenen',
			scope: 'Soort',
			allScopes: 'Nationaal en internationaal',
			source: 'Bron',
			allSources: 'Alle bronnen',
			noDiscipline: 'Alleen wedstrijden zonder veld of zaal',
			submit: 'Filteren'
		},
		scope: { national: 'Nationaal', international: 'Internationaal' },
		source: {
			excel: 'Excel',
			refassist: 'RefAssist',
			refassist_pdf: 'Feedbackformulier (PDF)',
			manual: 'Handmatig'
		},
		list: {
			heading: 'Wedstrijden',
			summary: '{total} wedstrijden, pagina {page} van {pages}',
			summaryOne: '1 wedstrijd, pagina {page} van {pages}',
			none: 'Geen wedstrijden gevonden met dit filter.',
			legend: 'Kies de wedstrijden',
			selectAll: 'Alles op deze pagina kiezen',
			selectNone: 'Niets kiezen',
			selectedCount: '{count} gekozen',
			maxHint: 'Je kunt maximaal {max} wedstrijden tegelijk aanpassen.'
		},
		item: {
			label: '{season}, {scope}, {seq}',
			seq: 'nummer {seq}',
			noSeq: 'zonder nummer',
			partner: 'Collega: {partner}',
			noPartner: 'Collega onbekend',
			competition: 'Competitie: {name}',
			noCompetition: 'Competitie onbekend',
			unknownTeams: 'Teams onbekend',
			date: 'Datum onbekend'
		},
		form: {
			heading: 'Instellen voor de gekozen wedstrijden',
			discipline: 'Veld of zaal',
			keep: 'Niet wijzigen',
			competition: 'Competitie',
			competitionHint:
				'Laat leeg om de competitie niet te wijzigen. Een naam die er nog niet is, wordt aangemaakt voor het seizoen van de wedstrijd.',
			submit: 'Toepassen op de gekozen wedstrijden'
		},
		pages: { previous: 'Vorige pagina', next: 'Volgende pagina', label: 'Pagina’s' },
		errors: {
			no_selection: 'Kies minstens één wedstrijd.',
			too_many: 'Je kunt maximaal {max} wedstrijden tegelijk aanpassen.',
			bad_id: 'Een gekozen wedstrijd is ongeldig. Laad de pagina opnieuw.',
			unknown_ids:
				'Een of meer gekozen wedstrijden bestaan niet meer. Er is niets gewijzigd. Laad de pagina opnieuw.',
			no_change: 'Kies een veld of zaal of vul een competitie in.',
			bad_discipline: 'Kies veld, zaal of niet wijzigen.',
			bad_competition:
				'De naam van de competitie mag niet leeg zijn en niet langer dan {max} tekens.',
			unauthorised: 'Je moet ingelogd zijn om dit te doen.'
		},
		done: {
			some: '{changed} van de {selected} wedstrijden zijn aangepast.',
			none: 'Er is niets gewijzigd: de gekozen wedstrijden hadden deze gegevens al.'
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
	},
	matches: {
		listTitle: 'Wedstrijden',
		listHeading: 'Wedstrijden',
		empty: 'Er zijn nog geen wedstrijden.',
		newLink: 'Nieuwe wedstrijd',
		noDate: 'Geen datum',
		unknownTeams: 'Teams onbekend',
		newTitle: 'Nieuwe wedstrijd',
		editTitle: 'Wedstrijd bewerken',
		saved: 'De wedstrijd is opgeslagen.',
		savedLink: 'Bekijk of vul aan',
		already: 'Deze wedstrijd was al opgeslagen. Hieronder staat wat er bewaard is.',
		scope: 'Soort wedstrijd',
		scopes: { national: 'Nationaal', international: 'Internationaal' },
		date: 'Datum',
		season: 'Seizoen {season}',
		status: 'Status',
		statuses: { played: 'Gespeeld', scheduled: 'Gepland', cancelled: 'Afgelast' },
		discipline: 'Veld of zaal',
		disciplines: { unknown: 'Onbekend', outdoor: 'Veld', indoor: 'Zaal' },
		homeTeam: 'Thuisteam',
		awayTeam: 'Uitteam',
		homeCountry: 'Thuisland',
		awayCountry: 'Uitland',
		partner: 'Collega-scheidsrechter',
		partnerHint: 'Kies een bestaande naam of typ een nieuwe.',
		competition: 'Competitie of klasse',
		tournament: 'Toernooi',
		tournamentLink: 'Gekoppeld toernooi (niet verplicht)',
		tournamentLinkHint: 'Uit je toernooienlijst; de dag volgt uit de datum.',
		noTournament: 'Niet gekoppeld',
		category: 'Categorie',
		round: 'Ronde',
		cards: 'Kaarten',
		cardsGreen: 'Groene kaarten',
		cardsYellow: 'Gele kaarten',
		cardsRed: 'Rode kaarten',
		less: 'Eén minder: {label}',
		more: 'Eén meer: {label}',
		noCards: 'Geen kaarten',
		score: 'Uitslag (niet verplicht)',
		homeScore: 'Doelpunten thuis',
		awayScore: 'Doelpunten uit',
		notes: 'Notities',
		grades: 'Cijfers (niet verplicht)',
		gradesLater: 'Cijfers vul je in als de wedstrijd gespeeld is.',
		sources: {
			self: 'Zelf',
			partner: 'Collega',
			coach: 'Scheidsrechterscoach',
			home_team: 'Thuisploeg',
			away_team: 'Uitploeg'
		},
		gradeDirect: 'Cijfer (1 tot 10)',
		gradeItems: 'Of vul de onderdelen van het formulier in',
		items: {
			wedstrijdmanagement: 'Wedstrijdmanagement',
			toepassing_spelregels: 'Toepassing spelregels',
			persoonlijkheid: 'Persoonlijkheid',
			samenwerken: 'Samenwerken',
			positionering: 'Positionering'
		},
		options: {
			score5:
				'Scheidsrechter laat in de wedstrijd zien aantoonbaar een hoger niveau aan te kunnen dan deze klasse',
			score4:
				'Scheidsrechter laat in deze wedstrijd op onderdelen meer zien dan deze klasse vraagt',
			score3: 'Scheidsrechter presteert in deze wedstrijd conform de verwachting voor deze klasse',
			score2:
				'Scheidsrechter laat in deze wedstrijd op onderdelen deels zien wat deze klasse vraagt',
			score1:
				'Scheidsrechter laat in deze wedstrijd zien deze klasse (op dit moment) niet aan te kunnen'
		},
		computed: 'Cijfer: {grade}',
		answered: '{count} van {total} beantwoord',
		clearGrade: 'Invoer wissen: {source}',
		storedGrade: 'Opgeslagen cijfer: {grade}. Leeg laten verandert niets.',
		tournamentGrade: 'Toernooicijfer (1 tot 10)',
		tournamentGradeHint: 'Eén cijfer voor het hele toernooi in dit seizoen.',
		feedbackNote: 'Feedbacknotitie',
		feedbackNotes: 'Feedbacknotities',
		noteOf: 'Feedbacknotitie {source}',
		tournamentNote: 'Feedbacknotitie over het toernooi',
		hasNote: 'notitie',
		noteBy: 'Door {name}',
		noteByOn: 'Door {name} op {date}',
		noteOn: 'Geschreven op {date}',
		noteEdited: 'Bewerkt op {date}',
		save: 'Opslaan',
		saveAndNew: 'Opslaan en nog een',
		errors: {
			invalid: 'Het formulier is niet geldig. Laad de pagina opnieuw.',
			stale:
				'Deze wedstrijd is intussen gewijzigd. Open haar opnieuw via Wedstrijden en voer je wijziging daar opnieuw in.',
			unauthorised: 'Je moet ingelogd zijn om dit te doen.',
			choice: '{field}: kies een van de mogelijkheden.',
			date: '{field}: vul een geldige datum in.',
			date_required: '{field}: vul een datum in.',
			date_kickoff: '{field}: deze datum past niet bij de aanvangstijd van de wedstrijd.',
			too_long: '{field}: de tekst is te lang.',
			number: '{field}: vul een geheel getal in dat niet te groot is.',
			grade: '{field}: vul een cijfer van 1 tot 10 in.',
			grade_both: '{field}: vul óf een cijfer óf de onderdelen in, niet allebei.',
			items_partial: '{field}: beantwoord alle onderdelen, of wis de invoer.',
			grades_not_played:
				'{field}: een wedstrijd met cijfers of feedbacknotities moet op Gespeeld staan.',
			tournament_required: '{field}: vul het toernooi in bij het toernooicijfer of de notitie.',
			tournament: '{field}: kies een toernooi uit het seizoen van de wedstrijd.',
			deleted:
				'Deze wedstrijd is intussen verwijderd. Haal haar eerst terug of verwijder deze invoer.',
			missing: 'Deze wedstrijd bestaat niet op de server.',
			user: 'Deze invoer hoort bij een ander account.',
			refused: 'De server heeft deze invoer geweigerd.'
		}
	},
	stats: {
		title: 'Statistieken',
		filters: 'Filters',
		all: 'Alle',
		season: 'Seizoen',
		discipline: 'Veld of zaal',
		scope: 'Landelijk of internationaal',
		classGroup: 'Leeftijds- of seniorengroep',
		from: 'Van datum',
		to: 'Tot en met datum',
		apply: 'Toepassen',
		clear: 'Filters wissen',
		menu: 'Onderdelen',
		totalLabel: 'Gefloten wedstrijden in deze selectie:',
		reportLink: 'Seizoensverslag om af te drukken',
		reportHint: 'Het verslag neemt niveau en leeftijdsgroep niet over.',
		empty: 'Geen gefloten wedstrijden met deze filters.',
		noData: 'Hiervoor zijn nog geen gegevens.',
		coverageBefore: 'Gebaseerd op',
		coverageBetween: 'van',
		coverageAfter: 'wedstrijden.',
		showAll: 'Toon alles ({count})',
		showLess: 'Toon de eerste 10',
		chartTop: 'De grafiek toont de eerste 10; de tabel bevat alles.',
		unknown: 'Onbekend',
		none: '–',
		mean: '{value} (n={n})',
		rank: 'Plek',
		rankTied: '{rank} (gedeeld)',
		count: 'Aantal',
		matches: 'Wedstrijden',
		average: 'Gemiddeld cijfer',
		teams: {
			heading: 'Wedstrijden per team',
			clubHeading: 'Wedstrijden per club',
			groupByClub: 'Groeperen per club',
			groupByTeam: 'Per team tonen',
			team: 'Team',
			club: 'Club',
			home: 'Thuis',
			away: 'Uit',
			last: 'Laatst gefloten'
		},
		scorelines: {
			heading: 'Uitslagen',
			heatmap: 'Aantal wedstrijden per uitslag (thuisdoelpunten tegen uitdoelpunten)',
			homeAway: 'Thuis / uit',
			cell: '{score}: {count}',
			played: 'Zoals gespeeld (thuis-uit)',
			normalised: 'Hoogste score eerst',
			score: 'Uitslag',
			shootouts: 'Met shoot-outs',
			shootoutTotal: 'Wedstrijden met shoot-outs:'
		},
		cards: {
			heading: 'Kaarten',
			totals: 'Kaarten in totaal',
			colour: 'Kleur',
			green: 'Groen',
			yellow: 'Geel',
			red: 'Rood',
			total: 'Totaal',
			perMatch: 'Per wedstrijd',
			measure: 'Maat',
			value: 'Waarde',
			known: 'Wedstrijden met bekende kaarten',
			average: 'Gemiddeld per wedstrijd',
			max: 'Meeste in één wedstrijd',
			none: 'Zonder kaart',
			bySeason: 'Kaarten per seizoen',
			byClass: 'Kaarten per leeftijds- of seniorengroep',
			group: 'Groep'
		},
		grades: {
			heading: 'Cijfers',
			overall: 'Gemiddeld over alle wedstrijden:',
			bySource: 'Gemiddelde per beoordelaar',
			source: 'Beoordelaar',
			bySeason: 'Cijfers per seizoen',
			byClass: 'Cijfers per leeftijds- of seniorengroep',
			byDiscipline: 'Cijfers per veld of zaal',
			group: 'Groep',
			overallColumn: 'Totaal',
			tournaments: 'Toernooicijfers',
			tournament: 'Toernooi',
			grade: 'Cijfer'
		},
		competitions: {
			heading: 'Wedstrijden per competitie',
			competitions: 'Per competitie',
			competition: 'Competitie',
			groups: 'Per leeftijds- of seniorengroep',
			group: 'Groep',
			levels: 'Per klasseniveau',
			level: 'Niveau'
		},
		colleagues: {
			heading: 'Wedstrijden per collega',
			colleague: 'Collega',
			given: 'Cijfer van collega',
			last: 'Laatst samen'
		},
		views: {
			label: 'Onderdelen van de statistieken',
			overview: 'Overzicht',
			development: 'Ontwikkeling',
			feedback: 'Feedback',
			matches: 'Wedstrijdbeeld',
			people: 'Coaches',
			international: 'Internationaal',
			completeness: 'Compleetheid'
		},
		unnamed: 'Wedstrijd zonder teams',
		date: 'Datum',
		match: 'Wedstrijd',
		share: 'Aandeel',
		percent: '{value}%',
		noNational: 'Er zijn geen landelijke wedstrijden in deze selectie.',
		items: {
			heading: 'Onderdelen van het formulier',
			intro:
				'Gemiddelde per onderdeel op de schaal tot 10, zodat formulieren met 1 tot 3 en 1 tot 5 punten samen kunnen.',
			item: 'Onderdeel',
			overallItem: 'Algeheel beeld',
			caption: 'Onderdelen per beoordelaar',
			chart: 'Elk nummer in de grafiek is een onderdeel:'
		},
		trend: {
			heading: 'Verloop van de cijfers',
			intro:
				'De dunne lijn met punten is het cijfer, de dikke lijn het gemiddelde van de laatste 5.',
			change: 'Vanaf {date} een formulier met 1 tot 5 punten in plaats van 1 tot 3.',
			marker: 'Nieuwe schaal',
			grade: 'Cijfer',
			rolling: 'Gemiddelde van de laatste 5',
			points: 'Verloop: {source}',
			seasons: 'Per seizoen: {source}'
		},
		calibration: {
			heading: 'Eigen oordeel vergeleken',
			intro:
				'Verschil tussen je eigen cijfer en dat van een ander, bij wedstrijden met beide. Een plus betekent dat je jezelf hoger beoordeelt.',
			other: 'Vergeleken met',
			gap: 'Verschil in cijfer',
			items: 'Verschil per onderdeel: {source}',
			caption: 'Eigen cijfer min dat van een ander'
		},
		progression: {
			heading: 'Ontwikkeling per niveau',
			group: 'Groep',
			level: 'Niveau',
			first: 'Eerste wedstrijd',
			levels: 'Per niveau',
			seasons: 'Wedstrijden per niveau per seizoen'
		},
		bests: {
			heading: 'Persoonlijke records',
			highest: 'Hoogste cijfer',
			lowest: 'Laagste cijfer',
			record: 'Record',
			value: 'Waarde',
			matches: 'Wedstrijden',
			bestItem: 'Sterkste onderdeel',
			weakestItem: 'Zwakste onderdeel',
			grades: 'Cijfers',
			items: 'Onderdelen',
			runs: 'Langste reeks op niveau',
			runIntro:
				'Opeenvolgende wedstrijden waarin elk onderdeel minstens op het verwachte niveau is (zonder onderdelen: cijfer 6 of hoger). Een wedstrijd zonder cijfer breekt de reeks.',
			from: 'Van',
			to: 'Tot en met',
			milestones: 'Mijlpalen',
			milestone: 'Mijlpaal',
			nth: 'Wedstrijd {number}',
			noMilestone: 'Nog geen 50 wedstrijden met een datum.'
		},
		feedback: {
			heading: 'Feedback',
			search: 'Zoek in de tekst',
			source: 'Van wie',
			submit: 'Zoeken',
			count: 'Opmerkingen:',
			inMatches: 'Wedstrijden met deze opmerkingen:',
			none: 'Geen opmerkingen gevonden.',
			clearSearch: 'Wis de zoekopdracht',
			list: 'Opmerkingen, nieuwste eerst',
			by: 'door {name}',
			undated: 'Zonder datum'
		},
		teamFeedback: {
			heading: 'Cijfer van teams en de uitslag',
			result: 'Uitslag voor het beoordelende team',
			results: { won: 'Gewonnen', drawn: 'Gelijkgespeeld', lost: 'Verloren' }
		},
		character: {
			heading: 'Doelpunten en wedstrijdbeeld',
			goals: 'Doelpunten per wedstrijd:',
			difference: 'Doelverschil',
			differences: 'Wedstrijden per doelverschil',
			outcome: 'Afloop',
			outcomes: { home: 'Thuisploeg wint', draw: 'Gelijkspel', away: 'Uitploeg wint' },
			outcomeCaption: 'Winst, gelijkspel en verlies',
			highest: 'Meeste doelpunten',
			score: 'Uitslag',
			total: 'Doelpunten',
			cards: 'Kaarten per doelverschil',
			cardsAverage: 'Kaarten per wedstrijd'
		},
		venues: {
			heading: 'Accommodaties',
			venues: 'Per accommodatie',
			venue: 'Accommodatie',
			halls: 'Per hal of veld',
			hall: 'Hal of veld'
		},
		rhythm: {
			heading: 'Belasting en ritme',
			months: 'Per maand',
			month: 'Maand',
			seasons: 'Per seizoen, veld en zaal',
			busiest: 'Drukste dag',
			day: 'Dag',
			multi: 'Dagen met twee of meer wedstrijden:',
			multiMatches: 'wedstrijden op die dagen:',
			weekdays: 'Per weekdag',
			weekday: 'Weekdag',
			weekdayNames: [
				'Maandag',
				'Dinsdag',
				'Woensdag',
				'Donderdag',
				'Vrijdag',
				'Zaterdag',
				'Zondag'
			],
			hours: 'Per aanvangsuur',
			hour: 'Aanvangsuur',
			hourValue: '{hour}:00',
			gaps: 'Tijd tussen wedstrijden',
			averageGap: 'Gemiddeld aantal dagen ertussen:',
			longestGap: 'Langste pauze in dagen:'
		},
		rounds: {
			heading: 'Rondes per toernooi',
			caption: 'Wedstrijden per ronde',
			competition: 'Competitie',
			season: 'Seizoen',
			round: 'Ronde',
			empty: 'Nog geen wedstrijden met een ronde.'
		},
		rematches: {
			heading: 'Opnieuw dezelfde teams',
			teams: 'Teams die je drie keer of vaker floot',
			pairs: 'Dezelfde twee teams twee keer of vaker',
			pair: 'Teams',
			noTeams: 'Nog geen team drie keer gefloten.',
			noPairs: 'Nog geen twee teams vaker dan een keer samen.'
		},
		coaches: {
			heading: 'Scheidsrechterscoaches',
			coach: 'Coach',
			average: 'Cijfer van coach',
			gap: 'Eigen cijfer min coach'
		},
		colleague: {
			title: 'Met {name}',
			back: 'Alle collega’s',
			together: 'Wedstrijden samen:',
			self: 'Eigen cijfer',
			given: 'Cijfer van collega',
			cards: 'Kaarten',
			perMatch: 'Kaarten per wedstrijd',
			list: 'Wedstrijden samen',
			empty: 'Geen wedstrijden samen met deze filters.'
		},
		completeness: {
			heading: 'Compleetheid van de feedback',
			intro:
				'Internationale wedstrijden krijgen een cijfer per toernooi en tellen hier niet mee als ontbrekend.',
			due: 'Landelijke wedstrijden:',
			rates: 'Reactie per beoordelaar',
			received: 'Ontvangen',
			missing: 'Ontbreekt',
			rate: 'Percentage',
			todo: 'Nog in te vullen',
			todoItem: 'Wat ontbreekt',
			cards: 'Zonder kaarten',
			teams: 'Zonder teams',
			colleague: 'Zonder collega',
			forms: 'Formulieren per wedstrijd',
			count: 'Aantal',
			yes: 'ja',
			no: 'nee'
		},
		international: {
			heading: 'Internationaal',
			none: 'Er zijn geen internationale wedstrijden in deze selectie.',
			total: 'Internationale wedstrijden:',
			tournaments: 'Toernooien',
			tournament: 'Toernooi',
			grade: 'Toernooicijfer',
			gradesChart: 'Toernooicijfers in de tijd',
			countries: 'Wedstrijden per land',
			country: 'Land',
			competitions: 'Wedstrijden per competitie',
			categories: 'Wedstrijden per categorie',
			category: 'Categorie'
		},
		selection: {
			notice: 'Selectie uit de statistieken.',
			back: 'Terug naar de statistieken',
			all: 'Alle wedstrijden'
		}
	},
	feedback: {
		title: 'Feedback',
		heading: 'Feedback',
		back: 'Alle feedback',
		filters: 'Periode en filter',
		season: 'Seizoen',
		currentSeason: 'Seizoen {season}',
		from: 'Van datum',
		to: 'Tot en met datum',
		rangeHint: 'Vul beide datums in voor een eigen periode; het seizoen telt dan niet mee.',
		rangeError: 'De periode is niet geldig. Vul twee datums in, de eerste niet na de tweede.',
		discipline: 'Veld of zaal',
		all: 'Alle',
		apply: 'Toepassen',
		clear: 'Filters wissen',
		automatic: 'Automatische samenvatting',
		automaticHint:
			'Berekend uit je cijfers, onderdeelscores en notities. Teksten worden alleen geciteerd, niet beoordeeld, en er gaat niets naar een externe dienst.',
		own: 'Eigen feedback',
		ownHint: 'Wat je zelf hebt ingevoerd. Dit telt niet mee in cijfers of gemiddelden.',
		newLink: 'Nieuwe feedback',
		empty: 'Geen eigen feedback in deze periode.',
		showDeleted: 'Verwijderde feedback tonen',
		deletedHeading: 'Verwijderde feedback',
		deletedEmpty: 'Er is geen verwijderde feedback.',
		period: 'Periode: {period}',
		previousPeriod: 'Vergeleken met: {period}',
		range: '{from} tot en met {to}',
		undatedOne: '1 wedstrijd zonder datum valt buiten een eigen periode.',
		undatedMany: '{count} wedstrijden zonder datum vallen buiten een eigen periode.',
		tooLittle: 'Te weinig gegevens',
		value: '{value} (n={n})',
		tooLittleN: 'Te weinig gegevens (n={n})',
		matches: 'Wedstrijden ({count})',
		previousMatches: 'Wedstrijden vorige periode ({count})',
		selfMatches: 'Wedstrijden met eigen score ({count})',
		coverage: 'Dekking',
		coverageMatches: 'Gespeelde wedstrijden: {count}',
		coverageGrades: 'Met een cijfer: {count} van {total}',
		coverageItems: 'Met onderdeelscores: {count} van {total}',
		coverageNotes: 'Met een notitie: {count} van {total}',
		overall: 'Gemiddeld cijfer',
		now: 'Deze periode',
		before: 'Vorige periode',
		change: 'Verschil',
		itemsHeading: 'Onderdelen',
		itemsHint: 'Scores van anderen op een schaal van 10. Je eigen score staat apart.',
		self: 'Eigen score',
		strongest: 'Sterkste: {items}',
		weakest: 'Zwakste: {items}',
		equal: 'Alle onderdelen met genoeg gegevens scoren gelijk.',
		extremesTooLittle: 'Sterkste en zwakste onderdeel: te weinig gegevens.',
		selfMinus: 'Eigen cijfer min dat van anderen',
		formNotes: 'Opmerkingen uit formulieren',
		tops: 'Recente tops',
		tips: 'Recente tips',
		none: 'Niets in deze periode.',
		counts: 'Eigen feedback in deze periode: tops {top}, tips {tip}, opmerkingen {remark}.',
		matchDeleted: '(wedstrijd verwijderd)',
		noDate: 'Geen datum',
		date: 'Datum',
		fromKind: 'Van wie',
		fromName: 'Naam (niet verplicht)',
		type: 'Soort',
		item: 'Onderdeel (niet verplicht)',
		noItem: 'Geen onderdeel',
		match: 'Wedstrijd (niet verplicht)',
		noMatch: 'Geen wedstrijd',
		text: 'Tekst',
		choose: 'Kies…',
		save: 'Opslaan',
		newTitle: 'Nieuwe feedback',
		editHeading: 'Bewerken',
		detailTitle: 'Feedback',
		point: 'Ontwikkelpunt',
		pointStatus: 'Status van het ontwikkelpunt',
		noPoint: 'Geen ontwikkelpunt',
		savePoint: 'Status opslaan',
		delete: 'Verwijderen',
		deleteWarning:
			'De feedback verdwijnt uit de lijst, de samenvatting en de startpagina. Er wordt niets gewist: je kunt haar terugzetten.',
		deleteConfirm: 'Feedback verwijderen',
		deletedNotice: 'Deze feedback is verwijderd.',
		undelete: 'Terugzetten',
		history: 'Geschiedenis',
		froms: {
			self: 'Zelf',
			coach: 'Scheidsrechterscoach',
			colleague: 'Collega',
			team: 'Ploeg',
			other: 'Overig'
		},
		types: { top: 'Top', tip: 'Tip', remark: 'Opmerking' },
		statuses: { open: 'Open', in_progress: 'Mee bezig', done: 'Afgerond' },
		fields: {
			entry_date: 'Datum',
			from_kind: 'Van wie',
			from_name: 'Naam',
			type: 'Soort',
			item: 'Onderdeel',
			match_id: 'Wedstrijd',
			text: 'Tekst',
			point_status: 'Ontwikkelpunt'
		},
		done: {
			created: 'De feedback is opgeslagen.',
			saved: 'De wijziging is opgeslagen.',
			unchanged: 'Er is niets gewijzigd.',
			deleted: 'De feedback is verwijderd.',
			undeleted: 'De feedback is teruggezet.'
		},
		errors: {
			required: '{field}: dit veld is verplicht.',
			date: '{field}: vul een geldige datum in.',
			choice: '{field}: kies een van de mogelijkheden.',
			too_long: '{field}: de tekst is te lang.',
			match_unknown: '{field}: deze wedstrijd bestaat niet.',
			match_deleted: '{field}: deze wedstrijd is verwijderd. Kies een andere.',
			type_has_point:
				'{field}: alleen een tip kan een ontwikkelpunt zijn. Kies eerst Geen ontwikkelpunt.',
			stale: 'Deze feedback is intussen gewijzigd. Open haar opnieuw en probeer het nog eens.',
			deleted: 'Deze feedback is verwijderd. Zet haar eerst terug.',
			invalid: 'Het formulier is niet geldig. Laad de pagina opnieuw.',
			unauthorised: 'Je moet ingelogd zijn om dit te doen.'
		}
	},
	report: {
		heading: 'Seizoensverslag {season}',
		formHeading: 'Verslag samenstellen',
		season: 'Seizoen',
		sectionsLegend: 'Onderdelen',
		sectionsHint: 'Niets aangevinkt betekent alles.',
		sections: {
			period: 'Periode en dekking',
			matches: 'Wedstrijden',
			tournaments: 'Toernooien',
			grades: 'Cijfers',
			cards: 'Kaarten',
			points: 'Ontwikkelpunten',
			summary: 'Samenvatting van de feedback'
		},
		contentLegend: 'Persoonlijke gegevens',
		quotes: 'Feedback letterlijk citeren',
		names: 'Namen van coaches en schrijvers van opmerkingen tonen',
		freeText:
			'Teksten worden letterlijk afgedrukt en kunnen namen bevatten, ook als namen uit staan. Controleer het verslag voordat je het deelt.',
		apply: 'Verslag bijwerken',
		print: 'Afdrukken',
		printStale: 'Je keuzes zijn nog niet verwerkt. Kies eerst “Verslag bijwerken”.',
		summaryHint:
			'Berekend uit cijfers, onderdeelscores en notities. Teksten worden alleen geciteerd, niet beoordeeld.',
		itemsHint: 'Scores van anderen op een schaal van 10. De eigen score staat apart.',
		printHint:
			'Zet in het afdrukvenster de kop- en voetteksten uit, anders staat het webadres op de pagina. Kies “Opslaan als PDF” voor een bestand.',
		unofficial:
			'Dit is mijn eigen, onofficiële overzicht van mijn wedstrijden. Het is niet van of namens een bond of vereniging.',
		created: 'Gemaakt op {date}',
		period: 'Periode: {period}',
		wholeSeason: 'het hele seizoen',
		range: '{from} tot en met {to}',
		since: 'vanaf {date}',
		until: 'tot en met {date}',
		discipline: 'Veld of zaal: {discipline}',
		total: 'Gespeelde wedstrijden in dit verslag: {count}',
		basedOn: '{what}: gebaseerd op {covered} van {total} wedstrijden.',
		known: 'Bekend voor',
		ofTotal: '{covered} van {total}',
		data: 'Gegeven',
		coverageCaption: 'Hoe compleet de gegevens zijn',
		fields: {
			dates: 'Datum',
			discipline: 'Veld of zaal',
			competitions: 'Competitie',
			level: 'Niveau',
			group: 'Leeftijds- of seniorengroep',
			grades: 'Cijfers',
			items: 'Onderdeelscores',
			cards: 'Kaarten'
		},
		undatedOne: '1 wedstrijd zonder datum valt buiten de gekozen datums.',
		undatedMany: '{count} wedstrijden zonder datum vallen buiten de gekozen datums.',
		unknownDisciplineOne: '1 wedstrijd waarvan veld of zaal onbekend is, telt niet mee.',
		unknownDisciplineMany: '{count} wedstrijden waarvan veld of zaal onbekend is, tellen niet mee.',
		byDiscipline: 'Per veld of zaal',
		byCompetition: 'Per competitie',
		byLevel: 'Per klasseniveau',
		byGroup: 'Per leeftijds- of seniorengroep',
		tournamentsNone: 'Geen toernooien in deze periode.',
		tournamentsCaption: 'Toernooien',
		days: 'Toernooidagen',
		daysTotal: 'Toernooidagen in totaal: {count}',
		tournamentKnown:
			'Toernooi bekend voor {covered} van {total} internationale of aan een toernooi gekoppelde wedstrijden.',
		datesKnown: 'Datum bekend voor {covered} van {total} toernooiwedstrijden.',
		gradesCaption: 'Gemiddeld cijfer, totaal en per beoordelaar',
		allSources: 'Alle beoordelaars samen',
		itemsCaption: 'Onderdelen per beoordelaar, op een schaal van 10',
		changeHint: 'Een verschil staat er alleen bij minstens {count} wedstrijden in beide perioden.',
		chart: 'Gemiddelde per beoordelaar in deze periode',
		noPoints: 'Geen ontwikkelpunten.',
		pointsHint:
			'Open punten uit alle perioden en afgeronde punten uit deze periode. De datum is die van de tip.',
		textLeftOut: 'Tekst weggelaten: citaten staan uit.',
		quotesLeftOut: 'Citaten zijn weggelaten.'
	},
	matchList: {
		filters: 'Filteren en sorteren',
		all: 'Alle',
		season: 'Seizoen',
		discipline: 'Veld of zaal',
		competition: 'Competitie',
		scope: 'Niveau',
		scopes: {
			national: 'Landelijk',
			district: 'District',
			international: 'Internationaal',
			other: 'Overig'
		},
		team: 'Team (thuis of uit)',
		venue: 'Accommodatie',
		partner: 'Collega',
		role: 'Rol',
		roles: { umpire: 'Scheidsrechter', reserve: 'Reserve', video: 'Video', other: 'Overig' },
		status: 'Status',
		deleted: 'Alleen verwijderde wedstrijden tonen',
		sort: 'Sorteren op',
		sorts: {
			date: 'Datum',
			season: 'Seizoen',
			competition: 'Competitie',
			partner: 'Collega',
			status: 'Status'
		},
		direction: 'Volgorde',
		directions: { asc: 'Oplopend', desc: 'Aflopend' },
		directionDefault: 'Standaard',
		apply: 'Toepassen',
		clear: 'Filters wissen',
		countOne: '1 wedstrijd',
		countMany: '{count} wedstrijden',
		noResults: 'Geen wedstrijden gevonden met deze filters.',
		caption: 'Wedstrijden',
		captionDeleted: 'Verwijderde wedstrijden',
		match: 'Wedstrijd',
		date: 'Datum'
	},
	detail: {
		back: 'Alle wedstrijden',
		data: 'Gegevens',
		grades: 'Cijfers',
		noGrades: 'Er zijn nog geen cijfers.',
		overall: 'Gemiddeld',
		tournamentGrade: 'Toernooicijfer',
		tournament: 'Toernooi',
		edit: 'Bewerken',
		delete: 'Verwijderen',
		deleteWarning:
			'De wedstrijd verdwijnt uit de lijst en de statistieken. Er wordt niets gewist: je kunt haar terugzetten.',
		deleteConfirm: 'Wedstrijd verwijderen',
		deletedNotice: 'Deze wedstrijd is verwijderd.',
		undelete: 'Wedstrijd terugzetten',
		done: {
			deleted: 'De wedstrijd is verwijderd.',
			undeleted: 'De wedstrijd is teruggezet.',
			restored: 'De eerdere versie is hersteld.',
			unchanged: 'Er is niets gewijzigd: de wedstrijd is al gelijk aan die versie.'
		},
		errors: {
			stale: 'Deze wedstrijd is intussen gewijzigd. Bekijk de geschiedenis en probeer het opnieuw.',
			deleted: 'Deze wedstrijd is verwijderd. Zet haar eerst terug.',
			invalid: 'Deze versie kan niet worden hersteld.',
			merged:
				'Deze versie kan niet worden hersteld: door een samenvoeging zouden thuis- en uitteam hetzelfde worden.',
			unauthorised: 'Je moet ingelogd zijn om dit te doen.'
		}
	},
	history: {
		heading: 'Geschiedenis',
		version: 'Versie {number}',
		noChanges: 'Geen zichtbare wijzigingen in de gegevens of cijfers.',
		caption: 'Wijzigingen in versie {number}',
		field: 'Onderdeel',
		before: 'Voor',
		after: 'Na',
		restore: 'Deze versie herstellen',
		restoreWarning:
			'De gegevens en cijfers worden weer zoals in versie {number}. Cijfers die later zijn toegevoegd, verdwijnen. Dit wordt als nieuwe versie bewaard, dus je kunt altijd terug.',
		restoreConfirm: 'Versie {number} herstellen',
		empty: '–',
		points: '{total} van {max}',
		note: 'Feedbacknotitie {source}',
		detailsChanged: 'onderdelen of gegevens gewijzigd',
		grade: 'Cijfer {source}',
		sources: {
			self: 'Zelf',
			partner: 'Collega',
			coach: 'Scheidsrechterscoach',
			home_team: 'Thuisploeg',
			away_team: 'Uitploeg',
			other: 'Overig'
		},
		reasons: {
			create: 'Aangemaakt',
			edit: 'Bewerkt',
			delete: 'Verwijderd',
			restore: 'Hersteld',
			import: 'Geïmporteerd'
		},
		fields: {
			seasonId: 'Seizoen',
			scope: 'Soort wedstrijd',
			seqInSeason: 'Nummer in seizoen',
			discipline: 'Veld of zaal',
			matchDate: 'Datum',
			kickoffAt: 'Aanvangstijd',
			competitionId: 'Competitie',
			category: 'Categorie',
			round: 'Ronde',
			homeTeamId: 'Thuisteam',
			awayTeamId: 'Uitteam',
			homeCountry: 'Thuisland',
			awayCountry: 'Uitland',
			venueId: 'Accommodatie',
			hallOrPitch: 'Veld of hal',
			classLabel: 'Klasse',
			poule: 'Poule',
			partnerId: 'Collega-scheidsrechter',
			role: 'Rol',
			cardsGreen: 'Groene kaarten',
			cardsYellow: 'Gele kaarten',
			cardsRed: 'Rode kaarten',
			homeScore: 'Doelpunten thuis',
			awayScore: 'Doelpunten uit',
			feeCents: 'Vergoeding',
			travelKm: 'Reisafstand (km)',
			travelCostCents: 'Reiskosten',
			status: 'Status',
			notes: 'Notities',
			legacyOverallGrade: 'Cijfer in Excel',
			tournamentId: 'Gekoppeld toernooi',
			tournamentDayId: 'Toernooidag'
		}
	},
	tournaments: {
		title: 'Toernooien',
		back: 'Alle toernooien',
		list: 'Overzicht',
		none: 'Er zijn nog geen toernooien.',
		createHeading: 'Nieuw toernooi',
		needSeason: 'Voeg eerst een seizoen toe.',
		create: 'Toernooi toevoegen',
		editHeading: 'Gegevens',
		save: 'Opslaan',
		name: 'Naam',
		season: 'Seizoen',
		discipline: 'Veld of zaal',
		scope: 'Niveau van organisatie',
		venue: 'Accommodatie (niet verplicht)',
		competition: 'Internationaal toernooi uit de competities',
		competitionHint: 'Het toernooicijfer en de notitie daarvan verschijnen op deze pagina.',
		none_chosen: 'Geen',
		matches: 'Wedstrijden: {count}',
		days: 'Dagen',
		noDays: 'Er zijn nog geen dagen.',
		addDay: 'Dag toevoegen',
		dayDate: 'Datum',
		saveDay: 'Datum opslaan',
		editDay: 'Datum wijzigen of dag verwijderen',
		newDayDate: 'Datum van de nieuwe dag',
		deleteDay: 'Dag verwijderen',
		dayNote: 'Notitie bij deze dag',
		saveNote: 'Notitie opslaan',
		matchesHeading: 'Wedstrijden',
		noMatches: 'Aan dit toernooi zijn nog geen wedstrijden gekoppeld.',
		noDay: 'Zonder dag',
		round: 'Ronde: {round}',
		partner: 'Collega: {partner}',
		totals: 'Totalen',
		cards: 'Kaarten',
		cardsValue: 'Groen {green}, geel {yellow}, rood {red}',
		cardsKnown: 'Gebaseerd op {count} van {total} wedstrijden.',
		cardsNone: 'Van geen enkele wedstrijd zijn de kaarten bekend.',
		partners: "Collega's",
		partnerCount: '{name}: {count}',
		noPartners: "Geen collega's bekend.",
		grades: 'Cijfers',
		noGrades: 'Nog geen cijfers.',
		tournamentGrade: 'Toernooicijfer: {grade}',
		feedback: 'Feedback',
		noFeedback: 'Nog geen feedback.',
		tournamentNote: 'Notitie over het toernooi',
		matchNotes: 'Wedstrijdnotitie',
		delete: 'Toernooi verwijderen',
		deleteHint:
			'Het toernooi wordt bewaard, maar niet meer getoond. Ontkoppel eerst de wedstrijden.',
		suggestionsLink: 'Voorstellen voor bestaande wedstrijden',
		backfill: {
			title: 'Voorstellen voor toernooien',
			intro:
				'Voorstellen voor wedstrijden die al zijn ingelezen. Alleen wat je bevestigt wordt gekoppeld.',
			undoNotice:
				'Koppelen geeft een wedstrijd een nieuwe versie. Een eerdere import van die wedstrijd kan daarna niet meer ongedaan worden gemaakt.',
			none: 'Er zijn geen voorstellen.',
			confirm: 'Koppelingen bevestigen',
			done: 'Opgeslagen.',
			errors: {
				stale: 'Er is intussen iets gewijzigd. Controleer de voorstellen en bevestig opnieuw.',
				unauthorised: 'Je moet ingelogd zijn om dit te doen.'
			}
		},
		proposedName: 'Toernooi {venue}',
		proposedDefault: 'Toernooi',
		suggestion: {
			legend: 'Toernooi (voorstel)',
			choice: 'Koppelen aan',
			choiceOf: 'Toernooi voor {match}',
			none: 'Niet koppelen',
			create: 'Nieuw toernooi: {name}',
			name: 'Naam van het nieuwe toernooi',
			nameHint: 'Geldt voor alle wedstrijden die je aan dit nieuwe toernooi koppelt.',
			why: 'Waarom: {signals}',
			signals: {
				card: 'toernooikaart van RefAssist',
				class: 'fase of NK in de klasse',
				official: 'bondsgedelegeerde of locatieleiding',
				international: 'internationaal toernooi',
				same_day: 'meer wedstrijden op dezelfde dag en accommodatie'
			}
		},
		done: {
			created: 'Het toernooi is toegevoegd.',
			saved: 'Opgeslagen.',
			deleted: 'Het toernooi is verwijderd.'
		}
	},
	manage: {
		label: 'Beheer',
		tabs: {
			seasons: 'Seizoenen',
			competitions: 'Competities',
			teams: 'Teams',
			venues: 'Accommodaties'
		},
		saved: 'Opgeslagen.',
		choose: 'Kies…',
		save: 'Opslaan',
		/** Error codes of the management forms. */
		errors: {
			required: 'Vul dit veld in.',
			too_long: 'Deze tekst is te lang.',
			choice: 'Maak een keuze uit de lijst.',
			label: 'Vul twee opeenvolgende jaren in, zoals 2026-2027.',
			date: 'Vul een geldige datum in.',
			dates_order: 'De einddatum ligt voor de begindatum.',
			season_exists: 'Dit seizoen bestaat al.',
			season_same: 'Kies een ander seizoen dan het bronseizoen.',
			season_used:
				'Deze competitie heeft wedstrijden of een cijfer en blijft daarom in haar seizoen.',
			duplicate_name: 'Er is in dit seizoen al een competitie met deze naam.',
			not_found: 'Dit bestaat niet (meer).',
			same: 'Kies twee verschillende namen.',
			home_away:
				'Samenvoegen kan niet: in een wedstrijd zouden thuis- en uitteam dan hetzelfde zijn.',
			count_changed:
				'Het aantal wedstrijden is intussen gewijzigd. Controleer het overzicht en bevestig opnieuw.',
			invalid: 'Dit formulier klopt niet. Laad de pagina opnieuw.',
			unauthorised: 'Je moet ingelogd zijn om dit te doen.',
			in_use: 'Er zijn wedstrijden aan dit toernooi gekoppeld. Ontkoppel die eerst.',
			day_in_use: 'Er zijn wedstrijden aan deze dag gekoppeld. Ontkoppel die eerst.',
			day_exists: 'Dit toernooi heeft al een dag op deze datum.',
			day_season: 'Deze datum valt niet in het seizoen van het toernooi.',
			days_outside_season:
				'Dit toernooi heeft dagen buiten dat seizoen. Pas eerst de dagen aan of verwijder ze.',
			wrong_competition:
				'Kies een internationaal toernooi uit hetzelfde seizoen, of laat het veld leeg.',
			competition_taken: 'Aan deze competitie is al een toernooi gekoppeld.'
		},
		seasons: {
			title: 'Seizoenen',
			list: 'Alle seizoenen',
			none: 'Er zijn nog geen seizoenen.',
			dates: '{start} tot en met {end}',
			competitions: 'Competities: {count}',
			editDates: 'Data van {season} wijzigen',
			createHeading: 'Nieuw seizoen',
			labelField: 'Seizoen',
			labelHint: 'Bijvoorbeeld 2026-2027.',
			start: 'Begindatum',
			end: 'Einddatum',
			datesHint: 'Leeg is 1 augustus tot en met 31 juli.',
			create: 'Seizoen toevoegen',
			rolloverHeading: 'Competities overnemen',
			rolloverIntro:
				'Kopieert de competities van een seizoen naar een ander seizoen. Gearchiveerde competities en toernooien gaan niet mee, en namen die er al zijn worden overgeslagen.',
			from: 'Van seizoen',
			to: 'Naar seizoen',
			rollover: 'Overnemen',
			rolled: 'Overgenomen competities: {count}.'
		},
		competitions: {
			title: 'Competities',
			filter: 'Seizoen',
			allSeasons: 'Alle seizoenen',
			show: 'Tonen',
			list: 'Overzicht',
			none: 'Er zijn nog geen competities.',
			noneInSeason: 'Dit seizoen heeft nog geen competities.',
			noSeason: 'Geen seizoen',
			matches: 'Wedstrijden: {count}',
			archived: 'Gearchiveerd',
			createHeading: 'Nieuwe competitie',
			needSeason: 'Voeg eerst een seizoen toe.',
			create: 'Competitie toevoegen',
			name: 'Naam',
			season: 'Seizoen',
			scope: 'Niveau van organisatie',
			discipline: 'Veld of zaal',
			both: 'Niet vastgelegd',
			level: 'Klasse (optioneel)',
			levelHint: 'Bijvoorbeeld Hoofdklasse of Topklasse.',
			group: 'Leeftijds- of geslachtsgroep',
			groupDerived: 'Afleiden uit de naam',
			back: 'Alle competities',
			renameHint:
				'Oude wedstrijden houden hun klasse. Een latere PDF-import met de oude naam kan die competitie opnieuw aanmaken.',
			tournamentHint:
				'Dit is een toernooi: naam, seizoen en soort staan vast, omdat de Excel-import het op naam zoekt.',
			archive: 'Archiveren',
			archiveHint:
				'Een gearchiveerde competitie wordt niet meer voorgesteld. De wedstrijden blijven in de lijst en de statistieken.',
			unarchive: 'Uit archief halen',
			done: {
				created: 'De competitie is toegevoegd.',
				saved: 'Opgeslagen.',
				archived: 'De competitie is gearchiveerd.',
				unarchived: 'De competitie is uit het archief gehaald.'
			}
		},
		merge: {
			teams: {
				title: 'Teams',
				intro: 'Voeg dubbele teams samen.',
				none: 'Er zijn nog geen teams.'
			},
			venues: {
				title: 'Accommodaties',
				intro: 'Voeg dubbele accommodaties samen.',
				none: 'Er zijn nog geen accommodaties.'
			},
			heading: 'Samenvoegen',
			source: 'Dubbele naam (verdwijnt)',
			target: 'Naam die blijft',
			preview: 'Bekijk wat er verandert',
			previewHeading: 'Bevestigen',
			summary: '{source} gaat op in {target}.',
			count: 'Wedstrijden die wijzigen (ook verwijderde): {count}.',
			warning:
				'Dit kan niet automatisch ongedaan worden gemaakt. Elke gewijzigde wedstrijd krijgt een nieuwe versie, waardoor een eerdere import van die wedstrijden niet meer ongedaan kan worden gemaakt.',
			confirm: 'Samenvoegen bevestigen',
			done: 'Samengevoegd. Gewijzigde wedstrijden: {count}.',
			list: 'Alle namen',
			matches: 'Wedstrijden: {count}',
			aliases: 'Ook bekend als: {aliases}'
		}
	},
	/** The owner's commands. Command names, flags, table names and CSV headers stay English. */
	cli: {
		failed: 'fout: {reason}',
		unknownError: 'onbekende fout',
		noDatabase: 'Geen database op {path}',
		backupNotFound: 'Back-upbestand niet gevonden: {path}',
		sameFile: 'Dat bestand is de database zelf',
		hasWal: '{path} heeft een -wal-bestand en is dus geen volledige kopie.',
		foreignKeys: 'De migratie liet {count} schendingen van verwijzingen achter: {sample}',
		preMigrateFailed:
			'De kopie van vóór de migratie ({path}) kan niet worden geschreven; de database is niet gewijzigd: {reason}',
		createUser: {
			usage:
				'Gebruik: npm run user:create -- <e-mailadres>\n  (in de container: node build/scripts/create-user.js <e-mailadres>)',
			tooShort: 'Het wachtwoord moet minstens {min} tekens zijn.',
			tooLong: 'Het wachtwoord mag hoogstens {max} tekens zijn.',
			common:
				'Dat wachtwoord is te bekend of te eenvoudig. Gebruik een langere zin als wachtwoord.',
			sameAsEmail: 'Het wachtwoord mag niet het e-mailadres zijn.',
			duplicate: 'Er bestaat al een gebruiker met dat e-mailadres.',
			invalidEmail: 'Dat lijkt niet op een e-mailadres.',
			noTerminal:
				'Het wachtwoord wordt alleen in een interactieve terminal gelezen. Gebruik in Docker `docker compose exec` (die maakt een terminal; gebruik geen -T), zie docs/DEPLOYMENT.md.',
			password: 'Wachtwoord: ',
			repeat: 'Herhaal het wachtwoord: ',
			aborted: 'Afgebroken.',
			mismatch: 'De twee wachtwoorden zijn niet gelijk.',
			created:
				'Gebruiker {email} is aangemaakt. Log in op de site; je stelt eerst een authenticator-app (TOTP) in.',
			failed: 'De gebruiker kon niet worden aangemaakt: {reason}'
		},
		backup: {
			usage:
				'Gebruik:\n  backup                     schrijf nu de momentopname van vandaag\n  restore <back-upbestand>   vervang de database (stop eerst de app)',
			written: 'Back-up geschreven: {path}',
			restored: '{path} is teruggezet.',
			kept: 'De vorige database is bewaard als {path}',
			keepDays: 'BACKUP_KEEP_DAYS moet een geheel getal van minstens 1 zijn, niet "{value}"'
		},
		restore: {
			integrity: 'De back-up is niet intact (integrity_check): {result}',
			notThisApp: 'Geen database van deze app: deze tabellen ontbreken: {tables}',
			newer: 'De back-up is gemaakt door een nieuwere versie van de app',
			unreadable: 'De back-up kan niet worden gelezen: {reason}',
			inUse: 'De database is in gebruik: stop eerst de app (docker compose stop app)'
		},
		verify: {
			usage:
				'Gebruik:\n  restore:verify <back-upbestand>   controleer een back-up tegen de live database (DATABASE_PATH)',
			backup: 'back-up: {path}',
			live: 'live:    {path}',
			integrity: 'integriteitscontrole (integrity_check): {result}',
			table: 'tabel',
			backupColumn: 'back-up',
			liveColumn: 'live',
			status: 'status',
			ok: 'ok',
			newer: 'ok, {count} nieuwer in live',
			missingInBackup: 'ONTBREEKT IN BACK-UP',
			missingInLive: 'ONTBREEKT IN LIVE',
			moreRows: 'MEER RIJEN DAN LIVE',
			passed: 'resultaat: ok',
			failed: 'resultaat: MISLUKT'
		},
		pdfCheck: {
			usage: 'Gebruik: npm run pdf:check -- <map> [--names] [--csv <bestand>]',
			source: 'bron',
			template: 'versie',
			items: 'onderdelen',
			grade: 'cijfer',
			date: 'datum',
			discipline: 'veld/zaal',
			status: 'status',
			ok: 'ok',
			okWarnings: 'ok, waarschuwingen: {count}',
			failed: 'MISLUKT: {reason}',
			files: 'Bestanden: {count}',
			read: 'Gelezen: {count}',
			failedSummary: 'Mislukt: {list}',
			kinds: 'Soort formulier: {list}',
			templates: 'Formulierversie: {list}',
			matches: 'Wedstrijden: {count}',
			perSeason: 'Wedstrijden per seizoen: {list}',
			perDiscipline: 'Veld of zaal: {list}',
			warnings: 'Waarschuwingen: {list}',
			none: 'geen',
			unknown: 'onbekend',
			wrote: '{path} geschreven'
		}
	}
} as const;
