# ADR 0036: Keep online gameplay lightweight and installation optional

- Status: Accepted
- Proposed date: 2026-11-23
- Accepted date: 2026-12-05
- Owner validation: Validated, completed on 2026-11-30.
- Implementation: [PR #623](https://github.com/cloud-native-aixmarseille/pleey/pull/623) adopted the lightweight online client. [PR #646](https://github.com/cloud-native-aixmarseille/pleey/pull/646) added optional installation. [Physical phone checks](../../deployment/qualification.md#manual-phone-test-record) remain required.

## Context

Parties require network access. Pleey needs a light application that stays usable on poor connections and avoids downloads competing with gameplay traffic. Offline execution and a second application distribution are not requirements.

## Decision

### Lightweight online gameplay

Reuse React/Vite and normal HTTP asset caching. Introduce no service worker, PWA/cache library, offline database, offline mutation queue, push service or native wrapper for this scope.

- Split routes/modules so editor, administration and future report code do not enter the critical player download. Make essential controls available before timed interaction and verify actual built chunks and transfers.
- Compress and cache content-versioned public assets appropriately. Revalidate launch HTML, configuration and manifest resources. Keep private authentication, API, game and grant responses out of shared/public asset caches.
- Avoid nonessential prefetches, update downloads, management polling and decorative transfers during play. Preserve accessible question content and reveal rules; do not prefetch unrevealed answers or silently omit required media.
- Use Colyseus native binary patches and StateView with a measured patch interval and minimal authorized projections. Do not introduce a second snapshot protocol, codec or live-state polling path.
- Publish authoritative phase/deadline changes and render countdowns locally against reconciled server time. Confirm committed commands promptly without waiting for a cosmetic patch interval. A client clock cannot authorize late answers.
- Reuse [ADR 0033's recovery lifecycle](./0033-coordinate-browser-recovery-with-xstate.md) for intermittent connectivity and uncertain outcomes. Do not queue offline answers or add a parallel reconnect framework.

Normal caching can reduce repeat downloads without a service worker. It cannot reserve a guaranteed bandwidth share for WebSockets. Reopen the worker decision only for a measured remaining need through a separate architecture review.

### Optional installation

Complete the existing Web App Manifest and icons with stable application identity, same-origin scope, a public launch URL, branding, standalone display and appropriate standard/maskable icons. Launch URLs contain no credentials, participant identifiers or party capabilities.

Installation remains optional; ordinary browsers support the complete product. Use actual browser capabilities or accurate, translated and accessible platform instructions without disrupting answer controls. Do not promise a universal install button, offline launch or persistent background connection.

Installed windows use the same application, current server session checks and native room recovery. Verify cookie/session behavior on actual platforms rather than copying identity or reconnect capabilities to manufacture continuity. Preserve phone, desktop and projector layouts.

#### Installed identity and launch review

P06-I was owner validated on 2026-12-01. Use one stable manifest identity for each Pleey installation, independent of user, party and release version. Keep an explicit same-origin `id`, scope limited to the supported application base path and a public landing-page `start_url`. For the current root deployment, the intended values are `id: "/"`, `scope: "/"` and `start_url: "/"`. Use the deployment paths qualified by preceding phases; this does not introduce arbitrary subpath hosting or a second configuration source.

An installed shortcut opens the ordinary application entrypoint. Current server identity and existing recovery rules determine subsequent navigation; the manifest carries no login state, private-party password, participant identity or reconnect capability. Changing accounts or joining another party must not change the app identity. Moving to a different origin is not a transparent identity migration.

The source audit on 2026-12-01 found that the existing [manifest](../../../../application/frontend/public/favicon/site.webmanifest) defines none of `id`, `scope` or `start_url`. The [document link](../../../../application/frontend/index.html) is root-relative, and the router is created without a basename. Do not assume that previous browser-created shortcuts all acquired the same identity. Inspect actual prior installations and preserve a matching computed identity where compatible with the selected public identity. When a previous route-derived shortcut cannot match it, document a deliberate one-time remove/reinstall path without clearing application credentials or unrelated storage; no migration shim is proposed.

The [Web App Manifest draft](https://www.w3.org/TR/2026/WD-appmanifest-20261118/#id-member), checked on 2026-12-01, defines the same-origin identity and defaults an absent `id` to the launch URL; an absent launch URL derives from the installing document. [Chrome's migration guidance](https://developer.chrome.com/docs/capabilities/pwa-manifest-id) recommends verifying the computed identity before adding an explicit one. These establish the design and migration risk, not universal browser behavior or completed device qualification.

#### Installation entrypoint review

P06-U was owner validated on 2026-12-01. Provide a translated "Install Pleey" action in existing navigation/help, available without signing up and away from answer controls. Use the existing design system and accessibility patterns. Prompt only after a deliberate user action; dismissal leaves ordinary browser use intact. When a native prompt is unavailable, provide tested platform instructions instead of a nonfunctional button or a browser-identification guess.

Keep browser events and the deferred prompt inside one infrastructure adapter, exposed through a narrow application port and bound by the existing frontend composition. Reuse plain availability/outcome values without leaking DOM events into application code. Retain the native user-gesture requirement, consume each prompt event at most once and clean up listeners with the runtime. Display mode describes the current window; it is not proof of installation elsewhere, shared authentication or background execution. No new PWA library or installation state machine is selected.

[Chrome's installation guidance](https://web.dev/articles/customize-install), checked on 2026-12-01, documents the deferred prompt and its single-use behavior; the events are browser-specific rather than universally supported manifest APIs. The consequence is a small platform adapter and maintained localized guidance, with actual device qualification required. A recurring promotion banner would add interruption without being necessary for this optional capability.

### Updates

Use the ordinary web release path and [ADR 0034's compatibility policy](./0034-release-complete-self-hosted-production-versions.md#upgrade-and-recovery). Retain assets needed by supported open clients and avoid forced reloads during timed play or unresolved command outcomes. Present safe, explicit upgrade guidance when a client must change version.

P06-V was owner validated on 2026-12-01. Use the same compatibility and recovery flow for ordinary tabs and installed windows. A compatible open client may continue within the release's supported compatibility bounds; deploying a newer release alone does not trigger a popup or reload. When existing server/bootstrap/reattachment checks establish that an update is required, show translated guidance and offer an explicit reload only outside timed interaction and after pending command outcomes have been reconciled. A failed asset request must remain distinguishable from a confirmed version mismatch. Do not silently interpret an uncertain answer as accepted or rejected to permit an update.

Keep compatibility checks and safe-update eligibility in the application boundary and the existing identity/party lifecycle from Phase 02. Presentation renders the message/action, while the browser navigation boundary performs the requested reload. Phase 06 applies and qualifies that behavior in installed windows rather than adding another update coordinator, version-polling timer, service worker or background download. Ordinary browser refresh, page discard and network recovery retain ADR 0033's existing recovery semantics. Incompatible deployments still use ADR 0034's declared maintenance; this policy does not promise uninterrupted games across those releases.

The trade-off is that an already open, compatible client may not use new features until its next ordinary reload. Retaining required public assets and proving update/failure behavior are release responsibilities. Installation adds no independent update service or alternative application lifecycle.

Check deployed service-worker history before release. If a Pleey-owned worker was actually deployed, retire its registrations and owned caches safely without clearing unrelated storage or authentication. Do not build retirement machinery for a worker that never existed. Service-worker activation/offline acceptance cases are outside this scope.

### Phase 06 verification on 2026-12-14

The history of the application, package manifests, container and chart sources through
[`4a43017b4`](https://github.com/cloud-native-aixmarseille/pleey/commit/4a43017b498b53aceaffc9a61b277045d70315b2)
showed no Pleey service-worker registration or worker asset. No retirement code
was added. Operators still need to check independently customized origins.

Headed Chromium 156.0.8078.4 computed different identities for the previous
manifest at `/` and `/identity/sign-in`. It reported an invalid start URL
and no suitable standard icon. With the new manifest, both routes and
`/install` resolved to the origin root with no installability errors.
The [user guide](../../../usage/installation.md) covers replacing a route-specific
shortcut. No site storage or session material is migrated.

On the isolated HTTPS Compose deployment, Chromium's DevTools Protocol installed
the app, launched it with the standalone window preference and uninstalled it.
The installed window recognized an existing registered session and respected
sign-out on reload. A guest resumed a private party without repeating the
password after reload and relaunch. Explicit control passed from the app to
a tab and back. A frozen browser tab resumed after the web image changed and loaded the earlier
sign-in chunk from the [retained public assets](../../deployment/recovery.md#compatible-web-updates).

The production Vite build reported 575.42 kB gzip for the main script
(572.76 kB on the previous build) and 0.92 kB for the lazy installation
screen. The latter was absent from the player entry path. In one Compose
`game-delivery.spec.ts` run with 200 ms latency, 200,000 B/s down and
32,000 B/s up, cold and repeat script transfers were 775,127 and 0 bytes.
Controls appeared at 5.36 s and 0.60 s respectively. The sending indicator
took 21.6 ms. These are fixture observations. The [release checks](../../deployment/qualification.md#installed-application)
still require real phones.

## Implementation gates

Phase 02 measures empty-cache guest entry, repeat visits, active questions with and without media, synchronized answers/reveals, interruption and reload recovery. Phase 04 extends these measurements to distributed operation and both load profiles. Record critical compressed JS/CSS/media bytes, time to usable controls, initial/rejoined state size, WebSocket bytes/frequency and answer/state latency.

Declare constrained download/upload, RTT, jitter, loss and brief-disconnection profiles. Establish numerical transfer and latency budgets during implementation; none are selected here. Preserve [ADR 0032's load and responsiveness gates](./0032-persist-game-commands-and-fence-runtime-ownership.md#capacity-and-responsiveness), with the 200-player party reported separately. Do not claim their latency targets on networks whose round trip already exceeds them or weaken the approved gates silently.

Phase 06 qualifies actual installation, public launch, session behavior and supported updates on the selected browser/device matrix. Gameplay under poor connections must already work in Phase 02 and retain its qualification through Phase 04.

## Consequences

This keeps one frontend and avoids another caching/update lifecycle. A first load still needs connectivity, and installation capabilities differ between browsers. Those limits fit the online product; performance depends on measured bundles, projections and delivery behavior rather than an installation badge.

## References

- [Web app installation](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)
- [HTTP caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Caching)
- [React lazy loading](https://react.dev/reference/react/lazy)
- [Vite chunk loading](https://vite.dev/guide/features#async-chunk-loading-optimization)
- [Colyseus state optimization](https://docs.colyseus.io/state/optimization)
