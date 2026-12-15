# ADR 0028: Unify authentication with Better Auth

- Status: Accepted
- Proposed date: 2026-11-23
- Accepted date: 2026-12-05
- Owner validation: Validated, completed on 2026-11-30.
- Implementation: [PR #623](https://github.com/cloud-native-aixmarseille/pleey/pull/623) adopted Better Auth for account and guest sessions, recovery and administration.

## Context

Registered accounts and guests need one identity authority across HTTP, management and realtime play. Guests must join, answer, view permitted results and reconnect without signup or login. Pleey retains organization permissions, party admission, participation ownership and controller policy in application/domain code.

## Decision

### Identity and integration

Use Better Auth with its anonymous and Admin plugins and supported Drizzle adapter. Use `@thallesp/nestjs-better-auth` for Nest handler mounting, guards, decorators and parser/hook integration. Library types stay in infrastructure/presentation; application ports expose Pleey-owned identity and authorization contracts. Remove equivalent custom integration instead of wrapping it in a second authentication framework.

Use database-backed sessions on the shared public origin with secure HttpOnly cookies, appropriate SameSite/CSRF/Origin protection and trusted proxy configuration. Sessions expire seven days after creation or renewal, with renewal during activity after the 24-hour threshold. Disable cookie session caching initially. PostgreSQL and PGlite follow [ADR 0038](./0038-assess-embedded-and-server-database-backends.md).

Establish a guest only after explicit play intent and a confirmed absent session, using [ADR 0033's Web Locks sequence](./0033-coordinate-browser-recovery-with-xstate.md#guest-bootstrap). A nickname or participant ID is not authentication. Anonymous identity grants no HOST, organization, content-ownership or administration authority. Private parties may require their admission password; no account credential is required from guests.

Verified session/controller checks and protected writes must have a proven transaction ordering against revocation. An earlier session lookup alone is insufficient. Revocation must affect HTTP writes, existing realtime connections and private state publication. Switching account A to B revokes the current A session before B login, preserving unrelated A-device sessions.

### Account recovery and administration

Keep public email/password signup and login when email delivery is disabled. Claimed addresses remain unverified and cannot establish mailbox ownership or grant permissions. Preserve existing verification evidence. Disabled delivery and temporary delivery failure are distinct; an outage must not silently change account policy.

Use native password-reset links for email and protected administrator-assisted recovery. Manual recovery requires an authorized installation administrator and sufficient independent account-ownership proof; knowing an email address or having container access is insufficient. The public recovery endpoint never returns the link or selects administrative delivery. The user chooses the password in the browser.

Retain a 30-minute default from native token creation, preserving explicit deployment configuration. Delivery retries and opening the link do not renew its deadline. Configure native one-time redemption and `revokeSessionsOnPasswordReset: true`; successful reset requires fresh login. Do not assume a later callback failure means the reset rolled back, or that creating another link invalidates all earlier links. Use the native expiry setting and transactional Drizzle integration, without another token engine.

Ship a short-lived administrator CLI in the same backend release, using Better Auth's Admin plugin and official CLI through shared application use cases and infrastructure adapters. Support administrator creation, listing, promotion, demotion and recovery initiation, plus authorized registered-account suspension/reactivation. Bundle compatible tooling; maintenance commands must not download `@latest` or start HTTP, game or job consumers.

Routine CLI actions require native administrator sign-in with protected input and an invocation-scoped session held in memory. Attempt native sign-out on completion/failure; native expiry covers interrupted cleanup. Initial bootstrap and independently authorized lost-password recovery use trusted deployment access without an existing administrator session. Failed ordinary sign-in is not a bootstrap exception. Bootstrap/recovery initiation must work without SMTP or an HTTP process; browser reset completion needs HTTP availability.

Use the same application authorization on CLI and exposed native HTTP operations. Do not fabricate sessions, change credentials through ad hoc SQL, mark email verified without evidence, enable impersonation or add an admin dashboard. Exclude permanent registered-account deletion until its ownership/history policy is reviewed separately. Native suspension revokes sessions until explicit reactivation and fresh sign-in, preserving ownership/history. Password recovery must not reactivate suspended accounts or silently downgrade them to guests.

Ordinary demotion/suspension must leave at least one effective enabled installation administrator. Enforce this under concurrent writes, not through a UI/preflight count. Logout, session revocation, initial bootstrap and authorized recovery remain possible. Party hosts and organization owners are not automatically installation administrators.

### Optional account linking

Link only when a guest chooses signup or sign-in. Persist a source-authenticated PREPARED intent; assign the target only from native verified linking context. Record proof before publishing target-session success. Apply ownership changes idempotently through the current game boundary. Configure `disableDeleteAnonymousUser: true`; [ADR 0029](./0029-retain-guest-identities-independently-of-party-history.md) supplies finite protection and cleanup.

| Situation                                      | Required behavior                                                                                                                         |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| No participation conflict                      | Transfer ownership while preserving participant IDs, answers and scores.                                                                  |
| Account already participates in this party     | Offer KEEP_ACCOUNT or CANCEL; preserve separate histories and never merge scores.                                                         |
| Cancel before ownership transfer               | Keep the original guest session and access to its participation. Continuing as the account may require fresh native sign-in.              |
| Account is active as a player in another party | Offer an explicit confirmed action to leave that identified participation, then link here, or Cancel. Never leave another party silently. |

Serialize conflict resolution against current identities/participations. Persist consent and dispatch through pg-boss; invoke the other party's normal Leave operation through its authoritative owner, reconcile its durable outcome, release its PLAYER claim, then recheck and transfer. A changed conflict needs a fresh decision. A committed departure is not rolled back or automatically rejoined if linking later fails. Preserve partial progress and both histories under ADR 0029's deadlines.

Authentication success is distinct from domain-transfer completion. A native linking error can still carry a target-session cookie. Guard the response and revoke an unpublished target session when necessary so Cancel preserves guest authority without invalidating unrelated account sessions. Never fabricate verified proof after a crash or destroy an account created before a later linking failure.

### Request protection and diagnostics

Baseline protection applies in every supported installation, independently of optional CAPTCHA:

| Boundary                                                               | Selected mechanism                                                                              |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Native authentication                                                  | Better Auth's database rate limiter.                                                            |
| Pleey HTTP/GraphQL, party admission and exposed server-side auth calls | `rate-limiter-flexible` with `RateLimiterDrizzle` on the configured PostgreSQL/PGlite database. |
| Live gameplay message floods                                           | Native Colyseus local per-client limits; no database counter lookup for every game message.     |

Use verified identity and trusted client addresses. Configure shared-IP budgets for a 200-player venue and simultaneous joins/reconnects; one abusive player must not lock out the party. Shared budgets require shared enforcement, not silent process-local fallback. No mandatory Valkey or separate counter service is introduced.

Route native unexpected failures through the existing Nest error boundary and controlled logger configuration. Preserve native statuses/cookies, public domain codes and localization. Do not log raw errors, SQL parameters, cookies, reset links, tokens or request bodies. Protect native middleware and server-side API entrypoints as well as Nest controllers. Reconcile native session state after ambiguous outcomes.

### Account and private-party migration

The retained-account conversion below belongs to `@pleey/upgrade` under
[ADR 0044](./0044-isolate-release-migrations-from-serving-code.md), validated
on 2026-12-05. Phase 03 extracts the Phase 02 conversion from normal identity
code, keeping its preservation/reset guarantees and historical fixtures.
Current authentication, administration and recovery remain with identity.

In the Phase 02 cutover, preserve registered IDs, permissions and resource ownership. Give imported accounts independently generated, unexposed random credentials hashed by native Better Auth, discard plaintext and require reset. Every retained account needs working email or independently authorized manual recovery. Invalidate old sessions, guest credentials and reset tokens. Historical-only guests become detached participants, not new auth users.

Require hosts to reset existing protected-party passwords before new admissions. Preserve party identity, private classification, content, history and results; missing replacement hashes must not make parties public. Already admitted users follow current-session/membership reconnect rules. Migration reruns preserve account passwords already reset and party passwords already replaced.

Use public `better-auth/crypto` scrypt helpers through a framework-free application hashing port for party passwords. A party stores its own opaque verifier; it is not a Better Auth account. Preserve pure input/admission rules while removing bcrypt-specific behavior.

Remove replaced Passport/JWT/refresh/guest authenticators, bcrypt, legacy password/reset services, obsolete guards/DTOs and duplicate wrapper integration in the replacing release. Preserve the useful workspace, accessibility and recovery requirements of ADR 0009. Coordinate the reset cutover outside active parties.

## Consequences

One native authentication system reduces duplicate credential code and supports complete guest participation. The costs are forced resets for imported users, temporary guest identities, a community integration dependency and careful linking/revocation transactions. Manual recovery may be unavailable when independent ownership proof is insufficient.

## Implementation gates

Phase 02 must deliver full current-product identity, guest lifecycle, administrator CLI and pg-boss cleanup/delivery on both databases. Verify cookie/Origin/CSRF handling, native endpoint policies, error secrecy, shared-IP protection, revocation races, concurrent administrator changes, linking/Cancel/partial recovery, reset expiry/redemption and privacy-preserving migration/reruns/restoration. Bound and measure concurrent scrypt verification.

Qualify the actual wrapper and HTTP integration. Resolve the previously observed Fastify-wrapper malformed-JSON mapping failure before using that fallback, and remediate affected Apollo dependency advisories before shipping those versions. Earlier isolated checks do not establish complete application or production performance. Phase 02 qualifies the selected HTTP adapter and single-worker Colyseus together; Phase 04 preserves these contracts through distributed operation.

## References

- [Better Auth anonymous plugin](https://better-auth.com/docs/plugins/anonymous)
- [Better Auth Drizzle adapter](https://better-auth.com/docs/adapters/drizzle)
- [Better Auth email/password and recovery](https://better-auth.com/docs/authentication/email-password)
- [Better Auth Admin plugin](https://better-auth.com/docs/plugins/admin) and [official CLI](https://better-auth.com/docs/concepts/cli#create-admin)
- [Community Nest integration](https://github.com/ThallesP/nestjs-better-auth)

## Shared-network authentication protection (validated 2026-12-03)

The implementation audit confirmed that Better Auth's native special rule applies three sign-in attempts per ten seconds per IP, including anonymous sign-in. Its default would reject legitimate shared-network bursts well below Pleey's 200-player party requirement. See the [native rate-limit guidance](https://better-auth.com/docs/concepts/rate-limit) and the qualified package's `api/rate-limiter` implementation.

The owner approved keeping Better Auth's native database IP limiter and supplementing it with account-specific `rate-limiter-flexible` protection through a narrow authentication hook. This refines the previously validated tooling split; Better Auth still owns sessions, credentials, native endpoint validation and native IP limiting. Reuse the existing Drizzle-backed counter adapter. Do not invent SQL counter mutation logic or run a second authentication engine.

Qualify larger shared-IP allowances alongside tight account-specific limits, including guest creation and registered-player sign-in bursts, targeted guessing, database outage and trusted-proxy spoofing. Limit failures return stable translated errors and retry guidance; credentials and account identifiers are not written into counter keys or logs. Live gameplay continues to use native local Colyseus message limits without a database counter on every answer.

This approval does not establish passing load targets or final production thresholds. PostgreSQL is the production counter store under [ADR 0043](./0043-require-postgresql-for-production-persistence.md); in-memory PGlite fixtures remain test-only.

### Implementation evidence, 2026-12-03

The NodeAdapter/native-auth integration check admitted concurrent bursts of 200
guest creations and 200 registered-account sign-ins from one IP on the isolated
PostgreSQL test service. Targeted account exhaustion, native network exhaustion
and independent-account access passed. The full affected HTTP test files took
19.83 seconds in the recorded local run after native configuration consolidation.
This is functional shared-network qualification, not the gameplay latency gate.
The native database counter test also covered competing adapter instances, expiry
and closed-store failure on PostgreSQL and in-memory PGlite fixtures.

Native Colyseus integration confirmed that exhausting new-connection budgets
rejects further reservations while existing answer and host commands continue.
These checks do not replace the required shared-resource gameplay load test.

The compiled administration entrypoint was exercised with a fresh isolated
database: bundled official CLI bootstrap, authenticated account listing, native
session cleanup, repeated unauthenticated bootstrap refusal and private recovery
file output passed. Native API integration covered last-admin protection,
unauthorized callers, required ownership confirmation, one-time reset, session
revocation and suspension preservation. No SMTP, HTTP listener or job consumer
was started by the administration process. The [Phase 02 CI run](https://github.com/cloud-native-aixmarseille/pleey/actions/runs/47493624203)
covered packaged deployment. Current commands are documented in the
[administration guide](../../development/backend/administration.md).
