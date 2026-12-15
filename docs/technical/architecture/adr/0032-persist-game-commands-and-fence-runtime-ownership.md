# ADR 0032: Persist game commands and fence runtime ownership

- Status: Accepted
- Proposed date: 2026-11-23
- Accepted date: 2026-12-05
- Owner validation: Validated, completed on 2026-11-30.
- Implementation: [PR #623](https://github.com/cloud-native-aixmarseille/pleey/pull/623) introduced durable receipts and scoring. [PR #641](https://github.com/cloud-native-aixmarseille/pleey/pull/641) added distributed ownership and fencing.
- Production scope: [ADR 0043](./0043-require-postgresql-for-production-persistence.md) supersedes the persistent PGlite provisions below. Production requires PostgreSQL.

## Context

Accepted answers, scores and participation must survive worker loss without duplicate effects or concurrent owners. PostgreSQL supplies durable authority; Colyseus supplies live rooms and synchronization. [PGlite](./0038-assess-embedded-and-server-database-backends.md) preserves the same business invariants within its single-process topology.

## Decision

### Durable commands and receipts

Persist business records rather than serialized Colyseus Schema: immutable played content, parties, stable participants, fresh round executions, submissions, results/rankings, command receipts and runtime ownership. Preserve nullable identity bindings under ADR 0029.

Use the following vocabulary consistently in the application model and new application-owned persistence, validated in P02-D on 2026-11-30. `PartyParticipant` retains the identity/history separation already selected in ADR 0029. These names do not rename native Better Auth, pg-boss or Colyseus internals.

| Application name      | SQL table                | Meaning                                                                                              |
| --------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------- |
| `PartyParticipant`    | `party_participants`     | One stable participation in a party, independent of the current authentication session               |
| `RoundExecution`      | `round_executions`       | One execution of played quiz/prediction content in a party; an explicit restart has a fresh identity |
| `PartyCommandReceipt` | `party_command_receipts` | Durable outcome for a command, supporting authorized retries without repeating effects               |
| `PartyOwnership`      | `party_ownership`        | The canonical current worker/incarnation, generation and expiry for one party                        |
| `IdentityTransfer`    | `identity_transfers`     | The bounded operation transferring participation from a guest identity to the authenticated target   |

Use PascalCase application types, camelCase fields and snake_case SQL names under the existing source-file conventions. Preserve existing durable IDs and history during the cutover. Transport DTOs and native Colyseus Schema remain separate representations; these application names do not authorize duplicating native authentication or room mechanisms.

Use one application mutation boundary for answers, admission, host actions, timers, controller changes, verified identity transfers and guest retirement. Server-created internal actors cannot be selected by public payloads. HTTP or job processes cannot bypass active game ownership.

A command carries semantic ID, relevant execution ID, controller context and validated business input. Derive actor/permission on the server. Receipt uniqueness is party plus actor scope plus command ID; hash business fields, excluding transport/session IDs, runtime epoch and controller generation.

Password commands retain the native salted scrypt verifier as their private
receipt comparison value. Never include a password or fast password fingerprint
in a generic semantic digest. Compare retries through the existing password
service outside the party lane and transaction, then recheck current authority
and the unchanged receipt before returning its safe outcome. Concurrent duplicate
commands reconcile against the committed verifier; a retry never reinstates an
old password after a later replacement.

Within one short transaction:

1. Obtain the needed locks in a consistent order; validate authority against database time after locking.
2. Verify current session, membership and read permission, or explicit internal-operation proof.
3. Return an existing matching receipt under current authorization, even if the original controller/phase is no longer current. A different payload with the same ID conflicts.
4. For a new effect, check current controller, role, lifecycle, execution, option and deadline.
5. Commit effects, safe receipt and necessary derived records atomically before acceptance or room publication.

Acquire only necessary rows/modes and prove conflicts with revocation, takeover, round closure and host transitions. Receipt responses must preserve reveal restrictions. A timeout or NOT_FOUND does not prove the original operation failed while it can still commit. Reconcile the same action or durable submission. On post-commit projection failure, stop normal processing and reload committed state.

Retain receipts throughout active, paused and recovering parties and for at least 24 hours after durable completion. Clean in bounded batches only after relevant work settles. Reads/retries do not extend eligibility. After purge, exact technical response recovery is not promised, but expired execution authority and durable constraints must still prevent duplicate effects. Never delete results with receipts.

### Local mutation scheduling

Use `p-queue` behind the application boundary: one ordered lane per party, one active mutation unit at a time, with independent parties running concurrently. Native Colyseus async handlers do not supply that exclusion. Remove equivalent promise-chain/queue/pause/drain machinery; do not introduce BullMQ or a second command hierarchy for gameplay.

Read-only publication uses the same FIFO lane without sealing a pending bounded
command batch. It runs after that batch commits and completes its projection.
Host, timer, controller and identity mutations remain ordering barriers. This
prevents the publication timer from fragmenting synchronized answer/reattachment
bursts, without priority reordering, a second queue or cached authorization.

A unit can be a short command or bounded ordered batch. Choose the smallest granularity meeting the load gates; no separate SQL round trip per answer is mandated and no batch size is selected. Preserve per-command authorization, receipts, deadlines and host/timer barriers.

Bound admission before allocating tasks. The library's queue-size waiter is not an atomic reservation. Timeout/abort is not proof that a database mutation stopped: hold the lane until actual commit/rollback. On authority loss or drain, stop new work, pause scheduling, settle unstarted work and await in-flight transactions. Bound deadlock/serialization retries using the same semantic ID.

### Ownership and fencing

Use one renewable PostgreSQL ownership lease per party with process-incarnation identity and increasing authority generation. Use `@nestjs/locks` for acquisition/renewal/loss/release/shutdown lifecycle through a Pleey PostgreSQL/Drizzle store, behind a framework-free ownership port. Reuse the canonical ownership row/generation; do not add an independent lock or process-local fallback.

Takeover and protected writes synchronize at the database boundary. A paused old worker cannot commit after a successor obtains authority. Check owner/token/expiry in the transaction performing the mutation; an earlier SELECT, external Valkey lock or cooperative AbortSignal is insufficient. Keep database locks short and outside network operations.

Uncertain/lost authority stops admission, mutations and publication. Prove obsolete room/socket handling separately: SQL fencing cannot retract already-buffered network data. Use supported Colyseus lifecycle/publication hooks rather than a second patch protocol. Native presence/matchmaking retain placement/discovery; the deployment platform supervises processes.

Select renewal/expiry and conservative local publication deadlines from measured behavior. No lease timing is approved. Accept the selected library's early-release maintenance risk only with concurrent-store, delayed-response, failure and shutdown qualification. [ADR 0035](./0035-operate-game-workers-with-safe-drain-and-recovery.md) defines planned transfer and orchestration.

### Worker-failure recovery

Automatically reconstruct affected parties without waiting for a browser, then wait for the authorized host to continue. If the current execution is still durably open, mark it interrupted and exclude its points from rankings/progression once, even if its old deadline elapsed during the outage. Preserve accepted answers, original scoring facts and the interruption label. Closed rounds remain unchanged.

Apply this under the successor's fenced authority and make repeated recovery idempotent. Never guess the exact crash time, accept queued offline answers, reopen the interrupted execution or treat reconnect as host consent. A supported explicit restart uses a fresh execution ID. Persist deadlines, paused remaining time and randomized order; ordinary timing rules remain authoritative outside crash/handover handling.

Successful planned handover preserves answers/scores/remaining time and automatically resumes previously running parties; already paused parties stay paused. Only durable successful-transfer evidence distinguishes it from a crash. A drain request alone cannot authorize automatic continuation.

### Content and deletion

Capture a consistent immutable version of all party content at the first successful host start: questions, options, correctness, timing, scoring inputs and needed media references, including unplayed questions. Commit with the start transition before publication. Repeated start, pause/resume, rewind, handover and reconstruction reuse that version. Concurrent authoring must not produce a mixed snapshot.

| Action                                                    | Policy                                                                                                                                              |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Delete a quiz/prediction with active or completed parties | Forbidden, including soft deletion and waiting/paused/recovering parties. No administrator bypass is introduced.                                    |
| Delete a game without associated parties/history          | Existing authorized behavior remains.                                                                                                               |
| Edit/remove source questions during play                  | Allowed under authoring permissions; changes apply to future parties, preserving current and historical content.                                    |
| Delete a project containing games                         | Atomically relocate games to a distinct authorized project in the same organization, then delete the source. Preserve the last-project restriction. |

Serialize game deletion with party creation. Project relocation preserves game/party IDs, retained historical references, deletion states, authority, deadlines and results; destination defaults must not rewrite active settings. Failed/conflicting operations leave no partial move. No cross-organization move, archive feature or new history-purge permission is selected.

### History and deferred reporting

Retain results, answers, scoring and played context without automatic age-based expiry. Guest cleanup, room disposal and receipt retention are independent. Registered users retain authorized personal history/progression; detached guests remain attributable in authorized host history without enabling nickname-based reclamation.

Keep enough context to explain results, including explicit correctness, unanswered versus void/unplayed status, selected answers, scoring rules and ranking inputs. Zero points alone does not mean failure. Preserve available legacy detail and mark missing detail as unavailable rather than inventing it. Source/scoring changes never rewrite past results.

New leaderboard downloads and detailed party reports are deferred to [issue #586](https://github.com/cloud-native-aixmarseille/pleey/issues/586) and a dedicated ADR. That follow-up retains the requirement for authorized host access after party completion to selected answers, outcomes, points and standings, without exposing other players' selections to players. Report formats, libraries, generated-file retention and new deletion policies remain outside this implementation scope.

### Capacity and responsiveness

| Required profile                                | Connected players |
| ----------------------------------------------- | ----------------- |
| 50 parties with 50 players each                 | 2,500             |
| One party with 200 players plus 49 with 50 each | 2,650             |

Include hosts and report extra observers separately. These are release profiles, not a 50-player room limit. Require local sending feedback within 100 ms, durable answer confirmation p95 within 250 ms and p99 within 500 ms. Include queue, pool, lock, commit and network delay. Exercise synchronized one-second answer bursts, near-deadline actions, transitions, reconnects and representative background work. Report the 200-player party separately, including failures/timeouts rather than excluding them.

Declare hardware, network, package versions, storage, replicas and connection budgets. Keep immutable content/current committed projections in rooms; avoid database polling for countdowns, whole-party reads per answer, per-recipient queries and repeated full leaderboard computation. Bound total pools and media/import/cleanup contention. Measure event-loop delay, encoding, bandwidth and browser responsiveness. Use official Colyseus load tooling/native SDK clients, existing Playwright/Vitest and sufficiently independent load generators.

## Consequences and implementation gates

This preserves durable effects with explicit authority and recovery, at the cost of write-path transactions, lease maintenance, retained history and measured scheduling. Phase 02 delivers revocation/takeover/close ordering, receipt cleanup, stale-writer/publication rejection, bounded queues, immutable content, deletion/relocation integrity and local crash scoring. Use the upstream lock-store contract and actual PostgreSQL/PGlite integration. Phase 04 extends the same implementation to distributed ownership, safe drain and handover, proving both load profiles without deferring core correctness.

## Password receipt hardening (2026-12-04)

Review of CodeQL findings 33 and 34 exposed a cheaper password-guessing path in
the initial implementation: the command receipt hashed a password-derived HMAC,
while admission used salted scrypt. HKDF purpose separation did not change that
cost if both the database and authentication secret were exposed.
[HKDF does not supply password stretching](https://www.rfc-editor.org/rfc/rfc5869.html#section-4).

The receipt now retains the existing native password verifier with a command-kind
tag, bypassing the generic SHA-256 digest. The application uses the existing
bounded password service for hashing and retry comparison. The first transaction
either commits the replacement or returns a private verifier from an authorized
existing receipt. After a successful comparison outside the party lane, a second
transaction rechecks authority and that exact receipt without applying another
password change. Missing receipts fail closed. No verifier reaches the browser.

This removes the weaker comparison value without adding cryptographic primitives
or changing native password parameters. A retry requires an additional scrypt
comparison and short transaction; unrelated gameplay remains outside that work.
PostgreSQL regressions cover concurrent duplicate commands, old-command replay
after a later replacement, revocation or receipt removal during verification,
and conflicts with non-password commands. The six focused unit/integration cases
passed locally in 3.26 seconds; this is regression evidence, not a load benchmark
or a substitute for the subsequent CodeQL scan.

## Phase 02 answer-burst qualification (2026-12-03)

The first single-worker implementation used one transaction per answer. A native
SDK load generator in a separate Node process measured p95 1,191 ms and p99
1,271 ms for three simultaneous 200-player bursts. This failed the approved
250/500 ms limits, although the individual persistence operations averaged about
6 ms. Serial transaction overhead accumulated within the authoritative party.

The Phase 02 implementation used the bounded ordered batches allowed above: at most
64 adjacent answers, coalesced for one event-loop turn inside the same `p-queue`
lane. Host, timer, controller and identity operations seal the pending batch.
Each answer retains current session/membership checks, its semantic fingerprint,
receipt, revision and deadline decision. SQL commits the accepted effects and
receipts together; invalid commands receive individual failures. A transaction
failure rolls back the complete batch. Replies and projection follow commit.

| Measured workload                             | Durable confirmations | p95    | p99    |
| --------------------------------------------- | --------------------- | ------ | ------ |
| Three simultaneous 200-player bursts          | 600                   | 132 ms | 172 ms |
| Same bursts with native pg-boss guest cleanup | 600                   | 91 ms  | 127 ms |

These are independent local samples, not evidence that background work improves
latency. Both retained all 600 results. The cleanup run queued 400 unused guests,
used two consumers and completed four retirements during play. It shared the
serving process's ten-connection pool. Environment: Node 26.14.0, PostgreSQL 19.0
in a local container, Intel Core i7-10750H at 2.60 GHz, 12 available hardware
threads, 32.4 GB RAM and loopback TCP. The room used the production 50 ms patch
interval, 10-second lease, 512-connection limit and 1,024-command admission budget.
Event-loop p99 was 315.6 ms in the cleanup sample, including round transitions.

Phase 04's [lease qualification](0035-operate-game-workers-with-safe-drain-and-recovery.md#ownership-lease-qualification-2026-12-13)
subsequently selected an eight-second default. The measurements here retain their
original ten-second setting.

A later run of the same cleanup workload retained all 600 answers with p95
77.3 ms, p99 113.5 ms and maximum 113.6 ms. Two retirements completed during play;
event-loop p99 was 211.8 ms. The scenario took 13.58 seconds on the same declared
hardware and network. These are local samples, not a capacity claim for a shared
production host or the distributed profiles.

The [CI qualification run](https://github.com/cloud-native-aixmarseille/pleey/actions/runs/47199644628)
repeated all 600 answers with p95 62.3 ms, p99 88.6 ms and maximum 88.7 ms.
Its runner exposed four AMD EPYC 9V74 CPUs and 16.76 GB RAM, with Node 26.14.0,
PostgreSQL in a local container and loopback TCP from the separate client process.
It retained the ten-connection pool and two cleanup consumers; two retirements
completed during play. Event-loop p99 was 194.0 ms. This remains a measured
single-worker workload, with no claim about physical mobile networks.

The opt-in scenario is maintained in `party-load.int.spec.ts` in the realtime
runtime (`PLEEY_RUN_LOAD_TESTS=true`, `PLEEY_TEST_DATABASE_URL` set). It includes
failed commands in its outcome and asserts the latency bounds. Existing database
checks cover replay, changed credentials/controllers, deadlines and rollback;
additional lane checks cover batch admission, host barriers and shutdown.

This evidence qualifies this measured answer workload. Browser feedback, impaired
networks, production-image resource limits, CPU-heavy media contention and the
Phase 04 distributed profiles still require their own measurements.

## Distributed batch collection (2026-12-12)

Phase 04 extends the same lane to at most 256 adjacent inputs and an 80 ms
collection bound. A host/timer/controller barrier or a full collection wakes it
immediately. Answer collection uses the projected eligible-participant count as
an early-flush hint; stale hints change batching only, never authorization,
deadlines or scoring. Read-only publication remains behind the complete batch
without ending collection. These changes avoid splitting a network burst across
serial transactions or waiting after a batch is already full.

Native measurements and remaining release gates are recorded in
[ADR 0035](0035-operate-game-workers-with-safe-drain-and-recovery.md#workstation-capacity-evidence).

## Reducing answer and publication contention (2026-12-15)

The distributed trace attributed 178 ms of a 219 ms answer batch to
connection acquisition. Reduce time spent holding each connection before
increasing the shared database budget. Keep sorted identity locks first.
Use the locked ownership row as the key for the party lock so the two
reads share a round trip. Read sessions, participants and receipts in
subsequent statements to retain a fresh [Read Committed snapshot](https://www.postgresql.org/docs/19/transaction-iso.html#XACT-READ-COMMITTED)
after waiting. Recheck the lease and session expiry at database time after
the blocking reads. A pending renewal can change the deadline while the
first lock waits. Check the deadline against the locked version. Answer
transactions materialize all blocking reads before sampling the database
clock in the same statement. Publication retains a separate final check.
No cached authorization or pre-commit acknowledgement is allowed.

The [diagnostic runs](0035-operate-game-workers-with-safe-drain-and-recovery.md#locating-contention-during-qualification-2026-12-15)
retain the original connection budget. An alternative using driver-wide
pipelining reached 338 ms answer p95 at 2,500 players and missed the crash
recovery limit. A trial changing temporary JSONB payloads to JSON reached
256 and 309 ms answer p95. Keep the existing driver configuration and JSONB.

## Packaged crash recovery qualification (2026-12-03)

The Kind lifecycle rehearsal killed the Node process inside the minimal bundle
image with `SIGKILL`, bypassing shutdown hooks. Two native clients had joined a
party and one had received a durable answer acknowledgement while the round was
still open. All clients disconnected before the kill. Kubernetes restarted the
container with a new process incarnation; pg-boss startup activation reconstructed
the party without a browser request and acquired a higher ownership generation.
The party waited paused for the host, the open round became interrupted and
excluded from scoring, and its accepted answer and receipt remained unchanged.

This verifies the packaged single-owner crash boundary. Native integration tests
separately exercise stale writes/publication, delayed lease grants and local
deadlines. It does not qualify Phase 04's cross-worker handover or recovery-time
targets. The maintained check is in `check-kubernetes-lifecycle.mjs`.
