# 9. Citadel users, sessions and library grants

Status: Accepted - 2026-10-27 (CDL-45). Amended by ADR 0013: usernames are sign-in identifiers, and app passwords are replaced by hashed per-device keys.

## Context

The headless server signed browsers in with OPDS-branded HTTP Basic credentials
from `CITADEL_OPDS_USERS`. Browsers showed their own Basic dialog, could not sign
out, and every user saw every library. OIDC (CDL-46), remote editing (CDL-37),
multiple libraries and roles all need a user model they can extend without risky
migrations.

## Decision

`citadel-core` owns `citadel.db` (`citadel_core::store`) alongside the library
contracts: the database is Citadel's own state, not only accounts, and both
hosts use it. Each host keeps it in its state directory (the server's
`stateDirectory`, the desktop's app-data directory), never inside a library
(ADR 0003). It is one concrete SQLite store; traits wait for a second backend.
Diesel embeds its migrations. Tables:

- `users`: opaque UUID `id`; `username` is unique case-insensitively. It is
  a sign-in identifier, not just a display name: OPDS Basic signs in by
  username, so renaming a user changes what each of their readers sends
  (ADR 0013). Sign-in passwords are Argon2id hashes and may be absent
  (OIDC-only users, the desktop's local user). OPDS keys live in
  `device_keys` (ADR 0013); the original `app_password` column is gone.
- `external_identities`: `(issuer, subject)` → user. Empty until OIDC; a user
  may have several.
- `sessions`: SHA-256 of an opaque 256-bit cookie token → user, with a 30-day
  sliding expiry. Revocation deletes rows; there are no JWTs.
- `libraries`: the registry, keyed by the library's Calibre UUID (Calibre's
  `library_id` table), with a display name and the canonical path it was last
  opened from. A library that moves keeps its ID, name and grants. A copied
  library shares its original's UUID, so registering the copy moves the entry
  to it; telling such copies apart is deferred.
- `properties`: installation-wide values, such as the desktop's local user ID.
- `library_grants`: user × library. v1 is binary access. A library a user cannot
  access is invisible: its routes answer 404, and its OPDS catalog rejects the
  user's device keys.

The store is split by concern: `users` (accounts and sign-in passwords),
`auth` (password checks, sessions, grants), `device_keys` (OPDS keys, ADR
0013), `libraries` (the registry) and `migrations`.

Migrations run whenever a host opens the store. Pending migrations apply
together in one transaction, so a failed run leaves the database as it was.
Before migrating an existing database, Citadel writes a consistent snapshot
next to it with `VACUUM INTO`, under a temporary name renamed into place once
complete, and names it in any migration error. Backup and migration hold an exclusive
lock on `citadel.db.lock`, so concurrent processes migrate once. A database
migrated by a newer build, or whose pending migrations would apply out of
order, is refused rather than opened.

`citadel.db.migrating` records a run in progress (from and to versions, the
backup, and how many runs have started from that version). The transaction
already keeps a dead process from leaving a half-migrated database; the
marker exists so that a migration which kills the process isn't retried
forever. An interrupted run is retried once; after a second, the database is
refused until the marker is deleted. Opening also runs `PRAGMA quick_check`.

A refused database is `StoreError::Unusable` with an `OpenFailure` (`Corrupt`,
`Incompatible`, `MigrationFailed`, `MigrationInterrupted`). The store never
recovers on its own; hosts decide when to. `CitadelStore::backups` lists the
backups this build can open, and `restore_backup`, `set_aside` (start fresh)
and `retry_migration` act on a closed store. None deletes a database; a
replaced file is renamed to `citadel.db.unusable-<unix time>` with its WAL
files. Server operators do the same by hand with the server stopped.

Backups are named `citadel.db.backup-<version>-<unix time>`; only the newest
three are kept, whether a migration or a snapshot wrote them. The desktop
takes a snapshot at launch when the newest backup is a day old, so a damaged
database can go back to a recent state. At startup a damaged database is
replaced by the newest backup that opens, and the app says so once it's open;
anything else starts without the local account and shows a recovery screen
with the steps that can help (`src-tauri/src/recovery.rs` decides which;
`src/lib/database-recovery/copy.ts` holds the wording).

The server always requires sign-in; `sharing.authenticationEnabled` and
`CITADEL_OPDS_USERS` are removed and rejected with migration hints.

Browsers sign in with `POST /api/session`, which sets an `HttpOnly`,
`SameSite=Lax`, `Path=/` cookie, `Secure` when `api.publicUrl` is https. Every API
request looks the session, user and grant up again. Unsafe methods must carry
the `api.publicUrl` origin when they carry an `Origin` header. Failed sign-ins
are limited by the sign-in guard (ADR 0017). The built frontend is public so signed-out browsers can
load the sign-in form; all data comes from the protected API.

OPDS remains HTTP Basic, checked against the device keys of users granted the
served library (ADR 0013). Before each sign-in check the server asks SQLite
whether `citadel.db` changed (`PRAGMA data_version` for other processes'
commits, `total_changes()` for its own) and reloads the list only if so, so
an admin change applies to the next request without a restart. Requests
without credentials skip the check. Guesses the sign-in guard (ADR 0017)
refuses still make it: the guard remembers a failed key together with the
keys it was checked against, so the keys must be current for a key added in
the meantime to work on the next try. If a reload fails, OPDS keeps the
keys it last loaded, so a key revoked meanwhile keeps working until a reload
succeeds; the failure is logged once and retried on every request.

The operator is the administrator. `citadel-server --config <path> users …`,
`grant` and `revoke` edit `citadel.db` from a separate process; `users add`
grants the configured library and prints generated passwords once. There is no
onboarding or administration UI. (ADR 0012 later adds an administrator role,
a printed setup code and setup in the browser.)

Every `LibraryService` write takes an `Actor`. The desktop passes its local
user; the server will pass the session's user when write routes land. The enum
is non-exhaustive so non-human actors can follow.

### Desktop

The desktop app has one real user, the local user, created on first launch and
named after the OS account. It has no sign-in password and is granted every
library it registers. Its device keys are what the desktop's readers sign in
with: Sharing settings create, rotate and revoke them (ADR 0013), and choosing
an OPDS username renames the local user. Desktop sharing may still run without sign-in
on local networks; only the server always requires it.

The desktop's library list is the registry. `settings.json` keeps only the
active library's Calibre UUID. Windows learn of list changes through a
`libraries-changed` event.

On first launch after upgrading, the desktop migrates once:
`opds-credentials.json` becomes the local user's name and a device key named
"Existing password" (ADR 0013), and is deleted (unreadable verifier-format files are discarded), and the
`settings.json` library list is registered under each library's Calibre UUID,
keeping display names and remapping the active library. Entries whose folder
no longer holds a readable library are dropped, and the user is told once.

## Consequences

Users, grants and device keys are per installation, not per library:
copying a library never copies access. The OPDS runtime no longer persists
credentials; hosts supply them from `citadel.db`.

Deferred without blocking this model: roles beyond access, library owners,
instance permissions, anonymous access, download-only permission, sign-up,
account linking, desktop-to-server tokens, audit logs (CDL-48), analytics
(CDL-49), and detecting duplicate library IDs.
