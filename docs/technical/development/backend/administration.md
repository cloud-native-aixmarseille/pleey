# Installation account administration

The `backend-admin` command uses Better Auth's native Admin plugin. It opens a
bounded PostgreSQL pool without starting HTTP, realtime, SMTP or job consumers.
The database must already have the release's committed migrations and data-ready
marker. Supply `DATABASE_URL`, `BETTER_AUTH_SECRET` and `FRONTEND_URL`, using
their `_FILE` settings for secrets where appropriate. Public installations require
HTTPS; isolated development may set `FRONTEND_REQUIRE_HTTPS=false`.

In a built checkout, run `pnpm --filter @pleey/backend-admin start --help`.
Build it and its dependencies with `pnpm --filter @pleey/backend-admin... build`.
The examples below use this command; use the administration image's entrypoint
when operating a packaged release.

## First administrator

```sh
pnpm --filter @pleey/backend-admin start bootstrap --email maintainer@example.org --name Maintainer
```

This runs the bundled official Better Auth CLI and its hidden password prompt.
It does not download tools or mark the address verified. Bootstrap is allowed only
when no installation administrator exists. Existing non-administrator accounts
may cause the official CLI to request confirmation. `--yes` confirms that prompt;
it never bypasses the database's first-administrator rule.

## Routine commands

Store the administrator's password in a file accessible only to its owner
(permissions `0600` or `0400`). The file contains one password, optionally followed
by a newline. Spaces are part of the password. Never put passwords in arguments,
command history or logs. Remove disposable credential files after the invocation.

```sh
pnpm --filter @pleey/backend-admin start list \
  --admin-email maintainer@example.org --password-file /run/secrets/admin-password
```

Each invocation signs in natively, holds its session in memory and attempts
sign-out on success or failure. An interrupted or unavailable cleanup remains
subject to native session expiry. Failed sign-in never falls back to deployment
recovery. Listing returns at most 100 registered accounts; use `--offset` for the
next page.

The same authentication arguments apply to:

| Command      | Additional arguments                       | Result                                                              |
| ------------ | ------------------------------------------ | ------------------------------------------------------------------- |
| `create`     | `--email`, `--name`, `--new-password-file` | Create another installation administrator                           |
| `promote`    | `--user-id`                                | Grant installation administration to an existing registered account |
| `demote`     | `--user-id`                                | Remove installation administration                                  |
| `suspend`    | `--user-id`                                | Suspend the account and revoke its sessions                         |
| `reactivate` | `--user-id`                                | Allow fresh sign-in again                                           |

Use the account ID from `list`. These actions preserve account ownership and
history. Demotion or suspension cannot remove the last enabled administrator,
including concurrent commands. Guests cannot become administrators. Installation
administration is separate from organization ownership and party hosting.

After an interrupted mutation, inspect the account before retrying. A lost
response does not establish that the database change failed.

## Account recovery without email

An administrator must independently verify account ownership before generating
and privately delivering a recovery link. An email address, claimed name or
deployment access alone is insufficient. Keep the evidence in the organization's
access-recovery process; use a non-secret reference to that review.
`--ownership-verified` is the operator's attestation, not automatic verification
of external evidence. Stop when sufficient evidence is unavailable.

```sh
pnpm --filter @pleey/backend-admin start recover \
  --admin-email maintainer@example.org --password-file /run/secrets/admin-password \
  --user-id ACCOUNT_UUID --ownership-verified --ownership-reference CASE_REFERENCE \
  --recovery-file /private/new-recovery-link.json
```

The output file is created with permissions `0600`; an existing file is never
overwritten. It contains a native reset link and its expiry, without printing the
link to standard output. Share it through the independently verified private
channel and remove the file afterward. Protect it like a password.

If an installation administrator has lost access, an independently authorized
operator with trusted deployment access may explicitly use `recover-admin`:

```sh
pnpm --filter @pleey/backend-admin start recover-admin \
  --user-id ADMINISTRATOR_UUID --ownership-verified --ownership-reference CASE_REFERENCE \
  --recovery-file /private/new-recovery-link.json
```

This separate command does not require the lost password. It only targets an
existing administrator and requires the same ownership review. It does not create
a session or change roles.

Generating a link needs neither SMTP nor an HTTP process. Completing the reset
requires the normal HTTP application and browser page. Links expire 30 minutes
after native creation by default; `PASSWORD_RESET_TOKEN_LIFETIME_MINUTES` may
explicitly configure this. Links are single-use; successful reset revokes the
account's sessions and requires fresh sign-in. Resetting a password does not
reactivate a suspended account.

See [ADR 0028](../../architecture/adr/0028-unify-authentication-with-better-auth.md)
for the identity, authorization and recovery decisions.
