# ADR 0033: Coordinate browser recovery with XState

- Status: Accepted
- Proposed date: 2026-11-23
- Accepted date: 2026-12-05
- Owner validation: Validated, completed on 2026-11-30.
- Implementation: [PR #623](https://github.com/cloud-native-aixmarseille/pleey/pull/623) adopted XState. [PR #641](https://github.com/cloud-native-aixmarseille/pleey/pull/641) added worker changes and handover. [Physical phone checks](../../deployment/qualification.md#manual-phone-test-record) remain required.

## Context

Identity changes, multiple tabs, uncertain commands and worker replacement need one application lifecycle owner. Native authentication and game libraries already own sessions, connections and synchronized state; the browser coordinator must not reproduce them.

## Decision

Use XState v5 with `@xstate/react` for product workflows spanning identity, party control and uncertain business outcomes. Use ordinary React state for simple local UI. Better Auth owns native session status/refresh; Colyseus owns transport, requests, reconnect and synchronized gameplay. Keep those stores authoritative rather than copying them into XState or another client store.

### Guest bootstrap

Create a guest only after explicit play intent and a confirmed absent native session:

1. Acquire a short same-origin Web Lock.
2. Re-read the session and reuse an existing guest/account.
3. If still absent, create through Better Auth and confirm the effective cookie session.
4. Release the lock before admission/gameplay.

Require native Web Locks for new guest creation, including one-tab creation, with secure-context feature detection. If unavailable, show accessible localized browser-update/open-in-supported-browser guidance; do not invoke guest creation or add a custom lock/polyfill. Reuse valid existing sessions without requiring a new one. Supported one-tab play requires no persistent browser store beyond the cookie.

An outage or lost reply does not authorize replacing a known identity. Recheck native session before retry and preserve checking/unavailable states while uncertain. Browser cancellation or releasing a lock cannot undo a server request already sent; unused identities can result from interrupted creation and follow [ADR 0029 cleanup](./0029-retain-guest-identities-independently-of-party-history.md). The lock is not server-side exactly-once execution.

### Identity lifecycle

Own the identity workflow above page routes. Revalidate on startup, foreground return and the qualified active-journey interval; coalesce overlapping checks. Do not refresh abandoned landing or ended-party pages forever.

On identity change, advance the generation, tear down old room capabilities, clear private views/caches and ignore callbacks from obsolete generations. Account A-to-B switching confirms current A-session revocation first; unrelated A sessions remain. Guest linking follows [ADR 0028](./0028-unify-authentication-with-better-auth.md#optional-account-linking), not a generic sign-out path. Only authoritative native outcomes establish expiry/retirement; new credentials cannot reclaim detached history by nickname.

### Shared room lifecycle

Use official `@colyseus/react` for one native room connection and read-only snapshots/subscriptions above lobby/question/results routes within a tab. All screens share that owner. XState coordinates prerequisites, observation, explicit takeover, durable reattachment and uncertain results; it does not implement another reconnect/backoff loop. Other tabs keep separate connections under server-enforced control rules.

Enable play only with current identity, authorized ACTIVE PLAYER membership, synchronized state and current controller authority. Socket connectivity alone is insufficient. Native reconnect applies while room/seat exists; reload, page discard and seat/process loss use current-cookie durable reattachment. Keep reconnect capabilities in memory only, never localStorage, IndexedDB, application snapshots or HTTP caches.

Foreground return triggers a coalesced readiness check, not replacement of a healthy room or automatic takeover. Explicit takeover makes the previous controller read-only. Component unmount, SDK close or transport loss must not execute the business Leave command. A committed Leave prevents stale callbacks from automatically rejoining.

Render crash reconstruction as host-wait with authoritative interrupted-round status. Successful planned handover follows preserved phase/time and automatic continuation under [ADR 0035](./0035-operate-game-workers-with-safe-drain-and-recovery.md#planned-handover). Do not infer either policy or host consent from connection loss. Reattachment cannot depend on the old socket's final notification.

### Command outcomes and private state

Render native read-only state; retain only local drafts, derived display and pending-command presentation. Do not create a second mutable gameplay or immutable-snapshot engine. Justify any minimal binding adapter by a concrete uncovered requirement.

Disable offline answer buffering and persisted answer queues. After a lost reply, reconcile the same semantic command ID/payload or authoritative result under current authorization; show uncertainty until resolved. Client cancellation cannot cancel a committed server effect. Preserve deadlines and reveal restrictions in all responses.

Ask for a private-party password only for new admission; reload/reconnect relies on current session/membership. Do not retain plaintext passwords for recovery. Keep localized feedback for takeover, unavailable identity, guest expiry, transfer and interrupted-round states.

## Replacement and implementation gates

Phase 02 introduces identity workflows, Web Locks, the shared Colyseus binding and the party workflow together. It deletes old token persistence, per-party guest stores, competing initialization and equivalent route-owned join/reconnect/reobserve effects, subscription registries, snapshot bridges and custom lifecycle machinery. Phase 04 extends these same actors for cross-worker reattachment and handover. A new actor around an unchanged old coordinator is not completion.

Verify StrictMode/remounts, route changes, pending joins, stale callbacks, session changes, takeover races, loss before/after answer commit, revocation before private state, canceled linking and missing Web Locks. Exercise actual iPhone Safari and Android Chrome: reload, early disconnect, 30-second backgrounding, more than five minutes suspended and network changes. Viewport emulation alone is insufficient.

Qualify runtime/compiler/React/SDK/schema compatibility and bundle cost. The upstream maintainer [confirmed MIT licensing](https://github.com/colyseus/react-tools/issues/16#issuecomment-7283512496) and added [the license notice](https://github.com/colyseus/react-tools/blob/cc776b010af8f8f2ac0b231f5f7f33f8821f8b70/LICENSE). The reviewed published archive lacked that notice; include the applicable upstream notice when distributing it and verify the actual selected artifact. No production compatibility or performance is implied by design approval.

## Consequences

Explicit product transitions and a shared room owner reduce competing effects. The costs are statechart concepts, extra packages and careful native-lifecycle integration. Guest recovery still requires surviving identity proof, and supporting poor mobile networks requires real-device evidence.

## Built-browser qualification (2026-12-03)

The production-image `game-delivery.spec.ts` scenario passed in desktop Chromium
with a 390 by 844 touch viewport. CDP throttled HTTP requests to 200 ms latency,
200,000 bytes/second download and 32,000 bytes/second upload. The player entry page
became ready in 4,984 ms cold and 561 ms warm. Script transfers were 760,847 bytes
cold and zero warm. Visible answer-sending feedback appeared in 24.3 ms.

The test withheld incoming WebSocket confirmations after the real server accepted
the answer, failed a lazy loaded account asset, verified that reload remained
blocked while the outcome was uncertain, and recovered through native reconnect.
Private-party reattachment needed no saved password, and the final score survived
reload. The case took 22.7 seconds. These HTTP throttling measurements do not
model WebSocket latency or physical-device suspension. Actual iPhone Safari and
Android Chrome qualification remains required under Phase 02 P02-T17.

## References

- [XState actors](https://stately.ai/docs/actors) and [React integration](https://stately.ai/docs/xstate/v5/xstate-react)
- [Web Locks](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API)
- [Colyseus React integration](https://docs.colyseus.io/getting-started/react)
