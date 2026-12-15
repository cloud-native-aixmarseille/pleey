# ADR 0029: Retain guest identities independently of party history

- Status: Accepted
- Proposed date: 2026-11-23
- Accepted date: 2026-12-05
- Owner validation: Validated, completed on 2026-11-30.
- Implementation: [PR #623](https://github.com/cloud-native-aixmarseille/pleey/pull/623) separated temporary identities from durable participation and results.
- Production scope: [ADR 0043](./0043-require-postgresql-for-production-persistence.md) supersedes the persistent PGlite provisions below. Production requires PostgreSQL.

## Context

Temporary guest credentials must not cause unbounded identity growth or erase durable party history. Retained results and the right to access them are separate from the lifetime of an anonymous session.

## Decision

### Participation and ownership

Use `PartyParticipant.id` as the stable business reference. Its nullable `userId` represents current authentication ownership. Enforce unique `(partyId, userId)` for non-null bindings while allowing multiple detached historical participants. Answers, scores and command attribution reference participant/round IDs and captured historical display data.

Explicitly detach before deleting authentication identities; restrictive foreign keys must prevent result cascades. Historical-only guest migration creates no auth User/Session. Registered directories and counts filter registered identities before pagination. A nickname, participant ID, IP or new cookie cannot reclaim detached history. Retained pseudonymous data is not automatically anonymous.

### Cleanup eligibility

A candidate must remain anonymous, be at least one hour old, have no protected transfer, and meet one of these conditions:

| Condition                                             | Eligibility                                                                     |
| ----------------------------------------------------- | ------------------------------------------------------------------------------- |
| Never admitted                                        | One hour after identity creation.                                               |
| Participated and every associated party durably ended | One hour after the last party's end.                                            |
| No unexpired session                                  | Eligible under the ordinary expiry path, including abandoned/non-ended parties. |

An ongoing lobby, running, paused or recovering party blocks early retirement of an unexpired guest. A result refresh or session renewal does not restart early-cleanup deadlines. Registered identities are excluded. Unexpected anonymous HOST authority, registered credentials or content ownership is an invariant failure to investigate, not permission to delete it.

Early retirement explicitly revokes native sessions before removal. Preserve participant IDs, played content, answers, scores and authorized host history. After retirement, reload cannot restore that guest's personal access or link the retired identity; a new guest cannot reclaim it. The grace period does not extend an expired session. [ADR 0028's native seven-day/24-hour session policy](./0028-unify-authentication-with-better-auth.md#identity-and-integration) remains unchanged.

### Finite linking protection

| Transfer state                       | Retention                                                             |
| ------------------------------------ | --------------------------------------------------------------------- |
| PREPARED                             | One hour after creation.                                              |
| VERIFIED, APPLYING or NEEDS_DECISION | Hard deadline 24 hours after verification; retries do not extend it.  |
| Terminal proof                       | 30 days, then remove/minimize without retaining the source auth user. |

Serialize timeout with executing work and terminalize as EXPIRED or EXPIRED_PARTIAL. Preserve committed ownership/departures, leave uncommitted memberships unchanged and expose partial progress. Never merge scores, undo acknowledged gameplay or choose KEEP_ACCOUNT automatically. Timeout alone does not revoke a live session; cleanup still checks its applicable eligibility rule.

### Retirement execution

Use temporary retirement intent, operation generations and business-effect receipts. Record intent and pg-boss dispatch atomically through the qualified persistence adapter. Recheck sessions, participation and transfer protection under a common lock order. Serialize retirement with guest creation/refresh, new admission, registration and account linking; the losing path cannot create usable authority after retirement or lose committed membership.

For expired identity bound to live participation, invoke server-only `ExpireAnonymousParticipant` through the current authoritative game boundary. Revoke controller/seat authority, release PLAYER/capacity claims, preserve KICKED or record LEFT/IDENTITY_EXPIRED, then detach `userId`. Phase 02 performs this through the fenced Colyseus lane, reconstructing a missing owner when needed; Phase 04 extends this to distributed ownership. Historical detachment and early cleanup of ended participation must not start an ended room or fabricate a gameplay Leave.

Final deletion rechecks that no authority/bindings remain, then removes eligible native identity/session rows and transient work atomically. Keep maintenance in identity infrastructure through canonical persistence. No private library API, administrator impersonation, expired self-service cookie or second workflow engine is used.

### Scheduling and restoration

Use pg-boss scheduling in the background-worker role, with startup catch-up and sweeps every 15 minutes. Start with at most 100 indexed candidates per batch, repeating batches within a bounded runtime budget; qualify this tuning against measured churn. Avoid SQL locks across network calls and duplicate schedulers in HTTP replicas. PGlite keeps its single database owner under [ADR 0038](./0038-assess-embedded-and-server-database-backends.md).

Healthy dependencies must clear eligible work within one hour at the declared churn fixture. Measure arrival rate, oldest eligible age, backlog, missed/failed sweeps and transfer deadlines, including repeated guest cohorts and retained history. Authentication growth should follow legitimate sessions and cleanup lag; history grows under its independent retention policy.

### Packaged cleanup qualification (2026-12-03)

The Kind rehearsal supplied two successive cohorts of 100 unused guests to the
minimal bundle installation on PostgreSQL 19. Each cohort began 45 minutes past
its one-hour eligibility threshold. The test sent the same native maintenance
job as the periodic sweep, then let the packaged worker's two retirement
consumers clear the backlog. Both cohorts reached zero backlog in 104.4 seconds,
within the one-hour eligible-age gate. Retained party scores were unchanged.
The test does not wait fifteen minutes to trigger a scheduled sweep, and it does
not establish sustained throughput for the later distributed load profiles.
`check-kubernetes-lifecycle.mjs` maintains this case; native identity tests cover
protected transfers, current-session races and history detachment separately.

Before restored traffic, invalidate restored sessions, room seats and one-time reset/verification capabilities. Terminalize restored nonterminal transfers as RESTORE_INVALIDATED or RESTORE_INVALIDATED_PARTIAL before replay, retaining only effects present in the restored database. Reconcile retirement against current time. Ordinary process restart does not trigger disaster logout.

Phase 02 implements this boundary through the migration image's explicit `restore`
operation under the existing deployment lock. Identity and party adapters own
their invalidation SQL; one transaction changes their authority, rotates the
installation authority epoch and accepts the native cleanup job. The data-ready
gate opens only after completion. This is a maintenance operation with all old
writers stopped, not an automatic startup action. See the
[recovery procedure](../../deployment/recovery.md#backup-and-restore).

## Consequences and implementation gates

This preserves durable history with bounded temporary identity storage, at the cost of losing guest personal access after cleanup or cookie loss. Deliver the full lifecycle in Phase 02 on PostgreSQL/PGlite, including live authority revocation, admission/refresh/linking races, deadline/partial recovery, bounded catch-up and restore invalidation. Phase 04 preserves it across distributed Colyseus workers. Native hooks alone are not proof of synchronization.
