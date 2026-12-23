# Phase 06: Optional application installation

- P06-I/U/V received owner approval on 2026-12-01. Implementation merged on 2026-12-15.
- Approved scope: [ADR 0040](../../architecture/adr/0040-sequence-complete-modernization-cutovers.md).
- Prerequisite: [Phase 05](phase-05-autoscaling-and-operations.md) merged and deployable.
- Implementation PR: [#646, `feat(web): complete optional application installation`](https://github.com/cloud-native-aixmarseille/pleey/pull/646).
- Next release: None in this modernization sequence.

Read the [shared execution contract](index.md#implementation-review-and-execution). This PR completes optional installation of the existing online application. Ordinary browser play, poor-network performance, mobile recovery and production delivery already work in earlier phases. Installation does not introduce another runtime or require an infrastructure service.

## Owner validation

The [official Nest module audit](../../architecture/adr/0039-separate-management-and-game-runtimes-in-one-workspace.md#official-nest-module-audit) found no additional backend module needed for this phase. Reuse the preceding release's identity, HTTP protection, public-asset caching and compatibility contracts. Optional browser installation does not justify a server-side cache, push transport, scheduler or workflow engine.

Inherited choices: [ADR 0036](../../architecture/adr/0036-add-an-installable-pwa-with-conservative-updates.md) selects the existing Web App Manifest, standard browser behavior and normal HTTP caching, without a service worker, offline answers, push service or native wrapper. Use the existing React/Vite, i18n and design system.

| ID    | Selection to validate         | Recommendation and consequence                                                                                                                                        | Status               |
| ----- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| P06-I | Installed identity and launch | Stable same-origin manifest `id`, scope and public landing-page `start_url`, respecting the supported deployment base path and containing no party/account capability | Validated 2026-12-01 |
| P06-U | Installation entrypoint       | A nonblocking translated installation action in existing application navigation/help; native prompt when available and accurate platform guidance otherwise           | Validated 2026-12-01 |
| P06-V | Client update experience      | Reuse the release compatibility contract for safe, explicit update guidance outside timed/uncertain interactions; no forced reload or second update orchestrator      | Validated 2026-12-01 |

Exact browser/device versions follow the supported release matrix. An implementation agent must verify actual platform behavior; user-agent guesses or desktop emulation alone do not prove installed-session continuity.

## Starting points

Inspect the existing [manifest](../../../../application/frontend/public/favicon/site.webmanifest), [document](../../../../application/frontend/index.html), favicon assets, route/base-path configuration, application navigation and translated guide sources. Reuse Phase 02's browser actors and Phase 04's reattachment behavior unchanged.

Check repository history and actual supported deployments for an earlier Pleey-owned service worker. If none existed, no retirement code is needed. If one existed, document the evidence and retire only its owned registrations/caches under ADR 0036; do not clear unrelated storage or authentication.

## Ordered implementation

### 1. Complete manifest and icons

Set stable application identity, public same-origin launch, scope, branding and standalone display. Preserve the supported deployment base path and verify redirects, CSP and asset MIME/cache headers through the real proxy. Create the required standard and maskable icon sizes from existing project artwork; validate safe areas and avoid duplicating a second branding system.

Apply [P06-I's identity choice](../../architecture/adr/0036-add-an-installable-pwa-with-conservative-updates.md#installed-identity-and-launch-review), validated on 2026-12-01: use one explicit identity per installation, independent of account, party and release version. The current root-deployment target is `id`, `scope` and public `start_url` set to `/`. Preserve only hosting paths already qualified in preceding phases; this phase does not add arbitrary prefix support. Audit computed identities for existing installed shortcuts before changing the manifest, preserving matches or documenting a one-time reinstall where prior route-derived identities cannot match. Keep the existing manifest location unless a concrete supported need requires moving it.

No launch URL, shortcut, icon URL or manifest field may contain session tokens, guest identifiers, private-party secrets or reconnect capabilities. The launch route obtains current server identity through the same browser application as an ordinary visit.

### 2. Add accessible optional installation guidance

Use actual browser capability detection for a native installation prompt. Where unavailable, provide accurate localized instructions for supported platforms. Keep the action outside answer controls and avoid repeated unsolicited prompts. Dismissal leaves the full ordinary-browser product usable.

Apply [P06-U's entrypoint choice](../../architecture/adr/0036-add-an-installable-pwa-with-conservative-updates.md#installation-entrypoint-review), validated on 2026-12-01: add the translated action to existing navigation/help for guests and registered users. One browser infrastructure adapter owns prompt events/listeners behind a narrow application port, wired through the existing frontend composition. Consume native events at most once, preserve the initiating user gesture and release listeners on disposal. Expose plain availability/outcomes to presentation; do not persist a prompt, create a second browser actor or infer global installation status from display mode.

Reuse existing components and translation conventions. Handle installed/standalone presentation without assuming that display mode guarantees shared cookies, permanent background execution or network availability. Preserve phone, desktop and projector layouts and keyboard/screen-reader access.

### 3. Verify launch, identity and updates

Launch installed windows through current session checks and the existing room lifecycle. Verify registered/guest behavior, private-party recovery, explicit controller takeover and ambiguous answer reconciliation. Never copy credentials/reconnect capabilities to persistent client storage to manufacture session continuity.

Reuse public content-versioned asset caching and private-response exclusions from earlier phases. Revalidate launch HTML/configuration/manifest resources; preserve assets required by supported open clients. An incompatible client receives safe explicit guidance through the existing compatibility boundary. Do not reload during timed play or an unresolved command outcome.

Apply [P06-V's update behavior](../../architecture/adr/0036-add-an-installable-pwa-with-conservative-updates.md#updates), validated on 2026-12-01: reuse Phase 02's compatibility/recovery flow unchanged for installed windows. A newer release alone does not trigger an update prompt or version polling. Existing bootstrap/server/reattachment checks identify required updates; application state determines safe action availability, presentation renders translated guidance and the browser navigation boundary performs a deliberate reload. Distinguish asset/network failures from confirmed incompatibility. An unresolved answer stays uncertain until reconciled, and incompatible deployments retain the declared-maintenance requirement.

Test ordinary web deployment updates while installed windows are open, suspended or reconnecting. Failure to load new assets must remain truthful and recoverable. No service-worker registration, offline database, offline mutation queue, background download coordinator or PWA library is introduced.

### 4. Complete documentation and removal

Update user-guide manifests, translations, generated documentation and screenshots together. Explain platform-specific installation/removal, network requirements, session/recovery behavior and safe update actions. Keep root readmes limited to orientation for end users and guide links.

Remove obsolete manifest/icon references and duplicate installation instructions. Preserve existing source artwork and unrelated browser storage. Record actual supported browser/device behavior, including limitations, without promising a universal install button or background socket.

## Acceptance and failure coverage

| ID      | Required proof                                                                                                                                     | Layer                                                   |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| P06-T01 | Manifest identity, scope, public launch and icons work through the actual supported deployment paths and HTTPS proxy                               | Static/build plus deployed browser                      |
| P06-T02 | Actual iPhone Safari, Android Chrome and supported desktop installation/open/remove flows match the guidance                                       | Real devices/platforms                                  |
| P06-T03 | Installed registered/guest sessions, private party recovery and controller takeover use the same server authority without persisted capabilities   | Actual installed-window journeys                        |
| P06-T04 | App switching, 30-second/over-five-minute suspension and impaired connections retain truthful uncertain-answer recovery                            | Real mobile/network exercises                           |
| P06-T05 | Open-client updates, missing assets and incompatible contracts do not force reload during timed/uncertain interactions or cache private responses  | Deployed two-release/browser exercise                   |
| P06-T06 | Installation guidance is optional, localized and accessible; ordinary browsers retain all journeys                                                 | Existing component/browser coverage                     |
| P06-T07 | No service-worker/offline/update framework or duplicate actor is introduced; conditional historical retirement only touches proven Pleey ownership | Dependency/reference scan and conditional browser check |
| P06-T08 | Generated guides/screenshots and final release smoke are current; critical player payload/recovery does not regress                                | Documentation plus built-product measurements           |

Reuse existing Vitest/Playwright and guide tooling; do not add a PWA test framework. Actual installed-window/device evidence is required where automation does not reproduce platform behavior. Run root checks and the affected product smoke against the final artifacts.

## Merge and completion

The [implementation observations](../../architecture/adr/0036-add-an-installable-pwa-with-conservative-updates.md#phase-06-verification-on-2026-12-14)
cover the desktop installation and the production proxy. The
[release procedure](../../deployment/qualification.md#installed-application)
tracks the remaining real-device checks. Retain the exact source and results
with the release candidate.

- [x] Owner validated P06-I/U/V. The manifest opens the home page and the optional [Install Pleey guide](../../../usage/installation.md) is available at `/install`.
- [x] The final [CI](https://github.com/cloud-native-aixmarseille/pleey/actions/runs/49504884924) passed for [PR #646](https://github.com/cloud-native-aixmarseille/pleey/pull/646).
- [ ] The [manual phone checks](../../deployment/qualification.md#manual-phone-test-record) for P02-T17 and P06-T02 through P06-T04 have passing evidence for both phones.
- [x] The application remains one online product with optional installation and no new service dependency.
- [x] [All six implementation PRs](index.md#phase-validation) and their adoption dates are recorded.
- [ ] The release candidate has passed all [release checks](index.md#release-qualification), including the exact-commit capacity gate.
