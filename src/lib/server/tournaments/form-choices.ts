import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import type { AppDatabase } from '../db/client';
import { competition, season, venue } from '../db/schema';

/** The choices of the tournament form: seasons, venues and international competitions. */
export function formChoices(db: AppDatabase) {
	const seasons = db
		.select({ id: season.id, label: season.label })
		.from(season)
		.where(isNull(season.deletedAt))
		.orderBy(desc(season.label))
		.all();
	const venues = db
		.select({ id: venue.id, label: venue.name })
		.from(venue)
		.where(isNull(venue.deletedAt))
		.orderBy(asc(venue.name))
		.all();
	const competitions = db
		.select({ id: competition.id, name: competition.name, season: season.label })
		.from(competition)
		.innerJoin(season, eq(season.id, competition.seasonId))
		.where(and(eq(competition.scope, 'international'), isNull(competition.deletedAt)))
		.orderBy(desc(season.label), asc(competition.name))
		.all()
		.map((row) => ({ id: row.id, label: `${row.name} (${row.season})` }));
	return { seasons, venues, competitions };
}
