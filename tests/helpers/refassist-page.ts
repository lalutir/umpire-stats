// Builds a fictional saved RefAssist appointments page, following the structure described in
// docs/IMPORT.md: one div.card-assignment per appointment. Every name is made up. The page also
// carries a token and account ids, which must never leave the parser.

export const SECRET = 'PLANTED-TOKEN-4f9a';

export interface MatchSpec {
	id?: string | null;
	home?: string;
	away?: string;
	/** As printed: 'zo 13 dec 2026'. */
	date?: string;
	time?: string;
	role?: string;
	venue?: string | null;
	poules?: string | null;
	colleagues?: string | null;
	extra?: string;
}

export interface TournamentSpec {
	title: string;
	/** As printed: 'za 20 jun - zo 21 jun 2026'. */
	range: string;
	location?: string;
}

const field = (label: string, value: string) =>
	`<div class="ca-field"><div class="ca-label">${label}</div><div class="ca-value">${value}</div></div>`;

export function matchCardHtml(spec: MatchSpec = {}): string {
	const s = {
		id: '1001',
		home: 'Testclub H1',
		away: 'Proefclub H1',
		date: 'zo 13 sep 2026',
		time: '14:30',
		role: 'Scheidsrechter · Veld',
		venue: 'Sportpark Voorbeeld<br>Laan 1<br>1234 AB Teststad',
		poules: 'Heren - 2e klasse - C',
		colleagues: 'x. Voorbeeld, y. Figurant',
		extra: '',
		...spec
	};
	const id = s.id === null ? '' : ` data-matchid="${s.id}"`;
	return `<div class="card card-assignment"${id} data-token="${SECRET}" data-accountid="${SECRET}">
	<input type="hidden" name="csrf" value="${SECRET}">
	<div class="ca-header">
		<div class="ca-teams"><span>${s.home}</span> <span>vs</span> <span>${s.away}</span></div>
		<div class="ca-meta"><span>${s.date}</span><span>${s.time}</span></div>
		<div class="ca-toolbar-right"><div class="dropdown-wrapper"><button></button>
			<div class="dropdown-menu"><div class="dropdown-item">Wedstrijddetails</div>
			<div class="dropdown-item">Ingevulde formulieren</div></div></div></div>
	</div>
	<div class="ca-footer"><span class="ca-footer-role">${s.role}</span><span class="ca-footer-distance">12 km</span></div>
	<div class="ca-body"><div class="ca-fields">
		${s.venue === null ? '' : field('Accommodatie', s.venue)}
		${s.poules === null ? '' : field('Poules', s.poules)}
		${s.colleagues === null ? '' : field("Collega's", s.colleagues)}
		${s.extra}
	</div>
	<div class="ca-confirm-strip">
		<div class="ca-reports-info"><div class="ca-reports-top"><span class="ca-label">Afgewerkte rapporten</span><span>1 / 1</span></div></div>
		<div class="ca-reports-info d-none"><div class="ca-reports-top"><span class="ca-label">Berichten</span><span>0 nieuw</span></div></div>
	</div></div>
</div>`;
}

export function tournamentCardHtml(spec: TournamentSpec): string {
	return `<div class="card card-assignment">
	<div class="ca-header">
		<div class="ca-teams">${spec.title}</div>
		<div class="ca-meta"><span>${spec.range}</span></div>
	</div>
	<div class="ca-body">${field('Locatie', spec.location ?? 'Sportpark Voorbeeld')}</div>
	<div class="ca-footer"><span class="ca-footer-role">Scheidsrechter</span></div>
</div>`;
}

export function refassistPage(...cards: string[]): string {
	return `<!DOCTYPE html>
<html lang="nl">
<head><title>Aanwijzingen</title><script>window.token = "${SECRET}";</script></head>
<body>
<nav data-account="${SECRET}">Mijn account ${SECRET}</nav>
<main>${cards.join('\n')}</main>
</body>
</html>`;
}

export const pageBytes = (...cards: string[]) => new TextEncoder().encode(refassistPage(...cards));
