// The audit writer. Every login, failure, logout, session revoke and TOTP change leaves one row in
// the append-only audit_log. Rows carry an action, the user id when known, a keyed hash of the IP
// address, and a small whitelisted detail object. They never carry a password, a code, a token or a
// raw email address or IP.

import { auditLog } from '../db/schema';
import { uuidv7 } from '../../uuid';
import type { AuthConfig } from './config';
import type { Db } from './context';

export const AUDIT_ACTIONS = {
	loginSuccess: 'auth.login.success',
	passwordOk: 'auth.login.password_ok',
	passwordFailed: 'auth.login.password_failed',
	secondFactorFailed: 'auth.login.second_factor_failed',
	rateLimited: 'auth.login.rate_limited',
	recoveryCodeUsed: 'auth.recovery_code.used',
	logout: 'auth.logout',
	sessionRevoked: 'auth.session.revoked',
	totpEnrolled: 'auth.totp.enrolled',
	recoveryCodesRegenerated: 'auth.recovery_codes.regenerated',
	userCreated: 'auth.user.created',
	importApplied: 'import.applied',
	importDiscarded: 'import.discarded',
	importUndone: 'import.undone',
	matchBulkEdit: 'match.bulk_edit',
	matchCompetitionSplit: 'match.competition_split',
	seasonCreated: 'season.created',
	seasonUpdated: 'season.updated',
	seasonRollover: 'season.rollover',
	competitionCreated: 'competition.created',
	competitionUpdated: 'competition.updated',
	competitionArchived: 'competition.archived',
	competitionUnarchived: 'competition.unarchived',
	teamMerge: 'team.merge',
	venueMerge: 'venue.merge',
	dataExport: 'data.export',
	tournamentCreated: 'tournament.created',
	tournamentUpdated: 'tournament.updated',
	tournamentDeleted: 'tournament.deleted',
	tournamentDayCreated: 'tournament.day_created',
	tournamentDayUpdated: 'tournament.day_updated',
	tournamentDayDeleted: 'tournament.day_deleted',
	tournamentBackfill: 'tournament.backfill'
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

/**
 * The actions that count towards a lockout. Only real failed guesses: a refusal (rate_limited) or
 * a correct password (password_ok) must never add to, or clear, the count. rate-limit.ts builds
 * its `action IN (...)` filter from this list, and a test pins it.
 */
export const LOCKOUT_FAILURE_ACTIONS: readonly AuditAction[] = [
	AUDIT_ACTIONS.passwordFailed,
	AUDIT_ACTIONS.secondFactorFailed
];

/** entity value of the rows that belong to a login attempt; entity_id is the account key. */
export const LOGIN_ENTITY = 'login';

/** The only keys a detail object may have. Anything else is a bug and throws. */
export const AUDIT_DETAIL_KEYS = [
	'reason',
	'session_id',
	'target_session_id',
	'scope',
	'count'
] as const;
type DetailKey = (typeof AUDIT_DETAIL_KEYS)[number];
export type AuditDetail = Partial<Record<DetailKey, string | number | boolean | null>>;

export interface AuditEvent {
	action: AuditAction;
	userId?: string | null;
	entity?: string | null;
	entityId?: string | null;
	ipHash?: string | null;
	detail?: AuditDetail;
}

/** Keyed hash of an IP address. 'unknown' stands in when the address is not available. */
export function hashIp(config: AuthConfig, ip: string | null | undefined): string {
	return config.hmacHex('ip-hash', ip && ip.trim() ? ip.trim() : 'unknown');
}

function checkedDetail(detail: AuditDetail): string {
	for (const [key, value] of Object.entries(detail)) {
		if (!(AUDIT_DETAIL_KEYS as readonly string[]).includes(key)) {
			throw new Error(`Audit detail key not allowed: ${key}`);
		}
		if (typeof value === 'string' && value.length > 200) {
			throw new Error(`Audit detail value too long for ${key}`);
		}
	}
	return JSON.stringify(detail);
}

/** Inserts one audit row. Call it inside the same transaction as the change it records. */
export function writeAudit(db: Db, now: Date, event: AuditEvent): void {
	const at = now.toISOString();
	db.insert(auditLog)
		.values({
			id: uuidv7(now.getTime()),
			createdAt: at,
			updatedAt: at,
			userId: event.userId ?? null,
			action: event.action,
			entity: event.entity ?? null,
			entityId: event.entityId ?? null,
			detailJson: event.detail ? checkedDetail(event.detail) : null,
			ipHash: event.ipHash ?? null
		})
		.run();
}
