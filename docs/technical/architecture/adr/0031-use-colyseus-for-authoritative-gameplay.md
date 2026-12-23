# ADR 0031: Use Colyseus for authoritative gameplay

- Status: Accepted
- Proposed date: 2026-11-23
- Accepted date: 2026-12-05
- Owner validation: Validated, completed on 2026-11-30.
- Implementation: [PR #623](https://github.com/cloud-native-aixmarseille/pleey/pull/623) introduced Colyseus. [PR #641](https://github.com/cloud-native-aixmarseille/pleey/pull/641) extended the same room and command model to distributed parties.

## Context

Pleey needs authoritative multiplayer parties with durable recovery, private admission and consistent views across devices. A native room belongs to one process; a worker can host many parties. Worker replacement preserves the business party/session through automatic browser reconnection, without requiring the same physical WebSocket to remain open.

## Decision

### Framework ownership and cleanup

Use Colyseus server, `@colyseus/sdk`, `@colyseus/schema` and native StateView. Reuse native requests/replies, initial state/patches, seats, room clocks/disposal, reconnect/backoff, presence, driver and lifecycle hooks. [ADR 0033](./0033-coordinate-browser-recovery-with-xstate.md) owns React integration. Nest continues to serve identity, management, party setup and authorized reads; active-party writes enter the realtime application boundary.

Rooms invoke framework-free use cases and project committed state once. Pleey owns scoring, phase rules, membership, authorization, durability and business outcomes. Keep one implementation of each rule. Durable history readers and result snapshots remain useful even though the old live snapshot protocol is removed.

In the Phase 02 cutover, remove Socket.IO gateways/events/configuration, custom request acknowledgements, live snapshot broadcasting and transport-only mappers, duplicated reconnect/reobserve loops, writable gameplay mirrors, timer bookkeeping covered by native clocks, and obsolete dependencies/tests/proxy paths/guides. Extract needed product rules before deleting mixed files. Do not retain an old event facade or add a generic replacement transport framework.

### Coordination and routing

When distributed parties are enabled, use Valkey with official `@colyseus/redis-presence` and `@colyseus/redis-driver`. Otherwise use native LocalPresence/LocalDriver with exactly one realtime process. Valkey is absent only when CAPTCHA is also disabled. Neither room listings nor Valkey are the authority for durable answers/scores; [ADR 0032](./0032-persist-game-commands-and-fence-runtime-ownership.md) owns that contract.

Keep one browser origin with worker-specific connection paths, each routing to exactly its intended process. Preserve host-only cookie authorization; never put session tokens in room metadata or worker URLs. Use native matchmaking and SDK-generated addresses, not another room directory or application WebSocket gateway.

| Deployment          | Selected routing                                                                                                                                |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Kubernetes          | Gateway API with Traefik as reference controller; one Service/HTTPRoute per actual worker.                                                      |
| Single-host Compose | Traefik File provider with a shared parent directory and atomic publication of complete Pleey-owned configuration. Traefik mounts it read-only. |

[ADR 0035's fleet-control role](./0035-operate-game-workers-with-safe-drain-and-recovery.md#fleet-control) discovers instances, manages owned routes and coordinates retirement. HPA changes desired counts, not route templates. Verify actual data-plane readiness before admission or destination activation. Preserve source routes while serving parties, and handle process restarts, stale selectors and delayed cleanup without redirecting old identities to replacement workers. Inventory failure is not evidence that all routes should disappear.

Single-realtime installations need no fleet controller. Compose integration requires shared filesystem access to its proxy configuration; no Swarm or arbitrary remote-proxy parity is promised. Do not use experimental `@colyseus/traefik` as the production integration.

### Identity, control and reconnection

Bind each connection to current cookie identity, durable participant and controller generation. Native room/session identifiers and retained authentication data do not replace current authorization. Reauthorize before private initial/reconnected state. Do not put the Better Auth token in `client.auth.token`; reconnect capabilities stay in memory.

Use native reconnect while the room/seat exists; reload or seat/process loss uses fresh cookie-authenticated durable reattachment to the current owner. Recovery must work without the old worker or its final notification. A transport disconnect, component cleanup or seat expiry is not the product Leave command and does not pause the party.

Allow one controlling connection per participant and per party HOST role across tabs/devices. Other authorized connections observe their permitted view. Explicit Take control changes the server generation and makes the previous controller read-only. Reconnect/foreground return cannot take over another controller or grant host authority. A still-current grant may resume after reauthorization. Organization/resource administration does not automatically grant live HOST control.

An explicit authorized Leave ends active participation and automatic rejoining after commit, preserving history. A later join is explicit and subject to current admission rules. Disable offline answer submission and SDK buffering; deadlines continue. After a lost answer confirmation, show checking/unavailable and reconcile the recorded outcome with the same semantic action ID before claiming success/failure.

### Private parties

Protect new admission with the party password and existing access rules, including direct room-ID joins and related HTTP/media reads. Discovery flags and possession of a code/link do not authorize entry. Store only the verifier supplied through [ADR 0028's hashing boundary](./0028-unify-authentication-with-better-auth.md#account-and-private-party-migration); keep passwords out of synchronized state, metadata, filters, URLs and logs.

Guests join without account registration or login. Already admitted players can reconnect/reload without the password when current session and durable membership authorize it. No saved plaintext is needed. A lost/expired identity, kick or completed Leave does not qualify for this recovery. Preserve protected-party privacy during the Phase 02 password migration.

### State visibility

Enforce native StateView projections on the wire, including initial state, late join, paused phases and recovery:

| Phase     | Player view                                                                             | Host live view                                                                                   |
| --------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Reading   | Current question and permitted media; no options.                                       | Same restriction, plus authorized controls.                                                      |
| Answering | Options and own selection/submission confirmation; no correctness/current-round result. | Options, controls and aggregate submission progress; no per-option distribution or early result. |
| Reveal    | Correct answer, aggregate distribution, own result and leaderboard.                     | Correct answer, aggregate distribution, leaderboard and controls.                                |

Other players' individual selections remain private even in the host live view after reveal. Current-round points, ranks and correctness must not leak before reveal; previously revealed scores remain available. Apply equivalent restrictions to receipts and HTTP/media reads. Existing authorized content-authoring access remains separate from the live host projection. UI hiding is insufficient. Share native views only where permissions/data are identical, and measure per-view encoding cost.

Preserve ADR 0017 scoring and authored prediction correctness. No new multi-select or live host outcome-resolution behavior is introduced. Source edits affect future parties under [ADR 0032's immutable start-time content](./0032-persist-game-commands-and-fence-runtime-ownership.md#content-and-deletion). New detailed reports/downloads remain deferred to issue #586; that deferral grants no additional live visibility.

## Phase 02 activation integration (2026-12-03)

Qualification exposed a race between durable startup/identity activation and the first browser joining a party. Colyseus 0.18.30 serializes competing `joinOrCreate` calls, but `createRoom` does not use that same creation guard. PostgreSQL correctly refused the second owner, leaving the browser with a transient matchmaking failure.

Coalesce overlapping activation calls per party inside the realtime adapter. Both authenticated native matchmaking and the background consumer use that adapter before native room access. It retains only pending promises, removes them after settlement and queries Colyseus for completed rooms. It is not a second room registry, placement policy or ownership lease. Different parties can activate independently; durable authority remains protected by PostgreSQL. Cross-process activation belongs to Phase 04's approved coordination boundary. Verify concurrent background activation and native admission against a real room before qualifying this integration.

## Consequences and implementation gates

Native room/state/lifecycle reuse removes substantial duplicate infrastructure. Durable recovery, fencing, privacy and admission still need Pleey integration. Adding replicas spreads parties but does not split a large room's execution. Valkey failures can affect admission/recovery even when database storage is healthy.

Phase 02 proves single-worker gameplay, current cookie/Origin authorization before state, private admission, raw-wire visibility, explicit takeover/Leave, uncertain answers, local crash recovery and complete replacement cleanup. Phase 04 adds real multi-worker routing and handover/crash recovery. It must prove both capacity and responsiveness profiles in ADR 0032, plus [ADR 0035's recovery targets](./0035-operate-game-workers-with-safe-drain-and-recovery.md#recovery-acceptance-targets). Qualify exact SDK/schema/React/Valkey releases and actual mobile browsers.

## References

- [Colyseus scalability](https://docs.colyseus.io/scalability)
- [StateView](https://docs.colyseus.io/state/view)
- [Connection lifecycle](https://docs.colyseus.io/sdk/connection)
- [Gateway API HTTPRoute](https://gateway-api.sigs.k8s.io/reference/api-types/httproute/)
- [Traefik File provider](https://doc.traefik.io/traefik/reference/install-configuration/providers/others/file/)
