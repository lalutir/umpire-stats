# 0002. SQLite as the only database, and "data kept forever"

Status: accepted; the backup part (Litestream, never-pruned snapshots) is superseded by ADR 0011

## Context

One user, a few thousand rows over a career, no concurrent heavy writes. The hard requirement is that data is never lost or deleted.

## Decision

SQLite in WAL mode on a Docker volume. No physical deletes (`deleted_at`), full match revisions, append-only audit log, additive migrations. Continuous replication with Litestream to a versioned DigitalOcean Space, droplet backups, never-pruned dated snapshots, and a full export in the UI.

## Alternatives considered

- Managed Postgres on DigitalOcean: more cost and operations for no benefit at this scale; a plain file is also trivially exportable and restorable.
- Postgres in Docker: same operational weight without the managed backups.

## Consequences

Single writer process (fine). Never run two app containers against the same file. Restores are tested with a drill (see `docs/DEPLOYMENT.md`). If multi-user ever matters, migrating to Postgres is a contained change because access goes through Drizzle.
