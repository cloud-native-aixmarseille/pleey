# Release qualification

CI checks each build automatically. After implementation is complete, deploy
the selected build of `main` to a [remote test installation](#remote-test-installation)
for [real-device checks](#installed-application). Record the
[workstation capacity result](#workstation-capacity) for the final source
revision before starting the release workflow.

## Automated checks

Use the tools pinned in [`mise.toml`](../../../mise.toml). The shared repository
linter runs first. Workspace checks use the frozen pnpm lockfile, build public
package exports, enforce dependency-cruiser and Biome boundaries, and run the
existing Vitest suites. Native AMD64 and ARM64 runners qualify the production
images, including Sharp, FFmpeg, FFprobe, resource limits and migration closure.
CodeQL analyzes application and tooling sources; generated `coverage/` report
assets are excluded from source analysis and retained as test artifacts.
Copied native dependencies retain Debian package metadata and copyright notices.
The build preserves libraries already supplied by the pinned hardened base.
Security fixes arrive through qualified base-image digest updates; the runtime
contains no shell or package manager. Image scans
on both architectures must discover FFmpeg and its codec libraries in worker, bundle and
upgrade images. HTTP/realtime images must exclude those processing dependencies; scanning only
the base image's package inventory is insufficient.
OpenDAL's native binding must load on both architectures. Preserve its Apache-2.0
and bundled MPL-2.0 notices in the deployed dependency tree. Image qualification
checks those notices alongside native file operations and image/audio/video processing.
Temporal images retain the native bridge, its Cargo inventory and upstream notices
under `licenses/sdk-core/`, while excluding its build-only Rust workspace and
source. Native checks must load that bridge on both architectures after packaging.
The public frontend image also runs Compose's media proxy with its separate
configuration. Check `/healthz` with the packaged `wget` in both configurations
as the deployment user with a read-only root filesystem. Scan the complete
frontend image, including the HTTP client and its runtime libraries.

CI builds `pleey-deployment.tar.gz` once from the tracked production files.
Both native runners replace the checkout's Compose directory with the extracted
archive before testing distributed parties, browser flows and user guides.
They also check that the admin and external Temporal database and service
overlays resolve. The release includes the same archive by artifact ID.

`scripts/run-browser-tests.sh` creates a disposable production Compose project
with random secrets, private HTTPS and a TLS-enabled mail capture service.
It seeds only its own database. Production images contain no seed executable.
The script removes its containers, data volumes and private files on exit and
retains useful failure diagnostics. `scripts/run-usage-docs.sh` uses that same
boundary for guide validation and screenshot capture.
The same import/reload/media/game journey also runs with
`PLEEY_TEST_STORAGE_PROVIDER=filesystem scripts/run-browser-tests.sh e2e test:ci tests/features/game-delivery.spec.ts`.
That installation mounts a persistent directory and starts no S3 service.
The same file covers a host-authored prediction from the guest's choice through
reveal, points and the final result after the host reloads.

The private quiz writes `player-network.json` to the Playwright report. Chromium
applies 200 ms latency, 200,000 B/s download and 32,000 B/s upload. The
WebSocket route varies incoming delivery by 5, 35, 10 and 55 ms in sequence
from the first state onward, preserving frame order on each connection.
It drops incoming confirmations until a disconnect. This simulates lost
application messages. Measure packet loss on the target network separately.
Keep the cold and repeat transfer sizes, time to controls,
encoded media body size, per-connection state sizes, application bytes, frame
rate and click-to-feedback interval. The local regression limits are 800 KiB
of cold scripts, 64 KiB of cold styles and 32 KiB of repeat scripts. On this
one-player fixture the initial state plus first patch must fit in 8 KiB on
both admission and rejoin. The [device checks](#installed-application) still apply.

`scripts/with-test-storage.sh pnpm test:ci` supplies private SeaweedFS for the
native S3 cases and removes that test service afterward. Set
`PLEEY_TEST_DATABASE_URL` to an isolated PostgreSQL server; fixtures create and
drop their own databases. The opt-in mixed-load gate is
`PLEEY_RUN_LOAD_TESTS=true pnpm --filter @pleey/e2e test:contracts contracts/party-processing-load.spec.ts`.
It measures the approved 200-player answer bursts while native imports, image
processing and guest retirement share a bounded database pool. Run it with the
native worker toolchain on declared resources, without unrelated build/test loads.

## Workstation capacity

Use a clean checkout of the selected release revision. Routine PRs and
merges do not each need a workstation run. GitHub CI runs the correctness
suites and the 200-player mixed-load case automatically. The 2,500/2,650-player
cases are mandatory release checks on the declared qualification workstation.

`scripts/with-test-distributed.sh` supplies isolated PostgreSQL, Valkey, Temporal
and verified TLS routing for native distributed tests. The
`distributed-orchestration.spec.ts` relay case exercises an unavailable
namespace, retries delivery, deletes the completed test execution and waits
for history to disappear before redelivering the same operation. The durable
outcome must survive without another workflow start. The script can wrap
the storage harness when both sets of services are needed.

Run the baseline with the local test services.

```sh
PLEEY_RUN_LOAD_TESTS=true scripts/with-test-distributed.sh \
  pnpm --filter @pleey/e2e test:contracts contracts/distributed-party-load.spec.ts
```

This command exercises the 2,500/2,650-player profiles, including ordinary background work,
planned handover and abrupt worker loss. All supervisors persist native statistics
during these runs. Retain the queue snapshots and oldest ready age, completed
imports and media per elapsed second, PostgreSQL client counts and limits,
fixture RSS and realtime event-loop measurements alongside game timings. A
missing snapshot during startup is unknown. Both queues must have observations
by the end of recovery. The baseline uses fixed consumer counts and a shared
PostgreSQL server.

For the contention comparison, prefix the same command with
`PLEEY_TEST_PROCESSING_SCALE=true`. Each burst adds a second set of
import and media consumers, delays storage reads by 150 ms, holds the test
workspace lock during measurement and then removes the extra consumers.
Both sets share a process and pool. Repeat with
`PLEEY_TEST_DEDICATED_TEMPORAL_DB=true` to isolate Temporal on a second
PostgreSQL server. The wrapper prints cumulative statistics for its two
databases. Measure peak utilization and connection headroom separately.

On the deployment under test, repeat both profiles with real pool autoscaling
and the same revision. Keep a single timeline of desired and ready replicas,
queue age, delayed or failed jobs, completion rates, storage delays, database
waits and limits per server, coordination delivery and game timings. Require
multiple scale-out and scale-in cycles, progress on reserved queues, no lost
submissions and no scale-down on stale data. Record the test duration.

Include a browser player in the synchronized bursts for each profile. Record
the click-to-sending interval and durable confirmation separately. Keep the
100 ms feedback limit and the 250 ms p95 and 500 ms p99 confirmation limits
on the declared network. Report the 200-player party separately. Record
impaired-network recovery separately when the RTT exceeds a latency limit.

Run capacity qualification separately from image builds and other test
suites. Keep the approved thresholds. Record the source commit, any source
changes, hardware, network, service resource limits, full command, timings
and failures with the candidate evidence.

The release workflow also requires a successful `capacity/workstation` commit
status with an evidence URL on its exact source revision. Missing or failed
qualification stops the workflow before release planning or candidate builds.
After all capacity checks succeed on a clean checkout, record the evidence and
publish the status with the authenticated maintainer CLI:

```sh
gh api --method POST "repos/cloud-native-aixmarseille/pleey/statuses/$(git rev-parse HEAD)" \
  -f context=capacity/workstation -f state=success \
  -f description='Both capacity profiles and recovery gates passed; see linked evidence.' \
  -f target_url=EVIDENCE_URL
```

Replace `EVIDENCE_URL` with the candidate PR or report containing the source,
hardware, command, full profile results and limitations. A new measurement must
first set this status to `pending`, and then `success` or `failure` from its
actual result, so a failed repeat cannot leave an older success active. If the
selected revision changes, measure the new commit and record a new status.
Never transfer a previous commit's result.

The native fixture uses five realtime processes, each with three PostgreSQL
connections, and five separate client processes.
It uses the configured eight-second ownership lease and 1.5-second handover
reattachment window. Lease timing changes require both recovery and healthy-load
qualification; shorter leases allow less database/process stall tolerance.
Every party's participants are spread across those clients, including the
200-player party. Report client event-loop/CPU measurements alongside server
measurements: a busy load generator can delay receipt handling and reconnection.
The clients still use the real Colyseus SDK, TLS proxy and complete handshake.
Set `PLEEY_LOAD_PROFILE_DIRECTORY` to a private disk-backed directory for optional
native CPU profiles. `PLEEY_LOAD_TRACE_QUERIES=true` records connection wait
time per answer batch, query timings by category and activity on surviving
workers during crash recovery. SQL parameters and credentials are excluded.
Compare connection wait with total batch duration. Match each affected party's
request and activation times to the host's return, relative to the crash.
Repeat acceptance measurements with both diagnostic options unset.

## Deployment and recovery

With the same candidate image variables and a built workspace, run
`scripts/run-distributed-compose-tests.sh` on the Docker host. It requires the
supported Node, pnpm, Docker Compose and native `flock` commands.
CI extracts Docker CLI and Compose from the candidate fleet-control image so
the host commands use the same qualified tools as fleet control. The harness
acquires the browser image before its bounded browser-startup check and retains
command timings/stderr across container replacement and restore.
The harness creates a
private Compose project, binds test access to loopback, registers the immutable
coordination version before waiting for realtime readiness, and exercises failed
hooks, interrupted CLI execution, cancellation, reduction and replacement.
It also interrupts coordination promotion with pinned work still running,
qualifies rollback and waits for native drainage before retiring the old container.
Successful scenarios also exercise normal Compose shutdown with lifecycle hooks
enabled, keeping the start-delivery relay available until realtime drain finishes.
Cleanup force-removes only that disposable project's containers and volumes;
this test cleanup is not an installation removal procedure.

Helm qualification uses chart-testing lint, the prepared archive's checksum,
deterministic render scenarios, strict kubeconform and native Kubernetes server
validation. Checkov scans that exact rendered manifest, including upstream
workloads. Its bundled Helm scanner cannot select the supported Kubernetes
version and misinterprets OCI pull diagnostics, so only that scanner is disabled.
CI requires image digests. Local Kind runs may use explicitly loaded tags.
Vendor non-root UIDs and digest caching are accepted; restricted Pod Security
and native dependency policies stay enforced. SeaweedFS token isolation is
checked on admitted Pods, including its dedicated S3 ServiceAccount. Valkey's
native authenticated health probes retain their Secret-backed environment.
Kind uses an enforcing Cilium CNI. Shared Gateway API, Traefik and
CloudNativePG prerequisites are installed separately. The application namespace
enforces restricted Pod Security. Only Pleey's named native Helm tests are
selected; some upstream diagnostic hooks require root and are unsuitable for
this namespace.

```sh
PLEEY_BACKEND_HTTP_IMAGE=... \
PLEEY_UPGRADE_IMAGE=... \
PLEEY_BACKEND_REALTIME_IMAGE=... \
PLEEY_BACKEND_WORKER_IMAGE=... \
PLEEY_BACKEND_COORDINATION_IMAGE=... \
PLEEY_BACKEND_FLEET_CONTROL_IMAGE=... \
PLEEY_BACKEND_BUNDLE_IMAGE=... \
PLEEY_BACKEND_ADMIN_IMAGE=... \
PLEEY_FRONTEND_WEB_IMAGE=... \
PLEEY_E2E_IMAGE=... \
  scripts/test-chart.sh CHART_ARCHIVE SHA256
```

The Kubernetes harness exercises browser traffic, SMTP, allowed and denied
connections, simultaneous migration attempts, deliberate migration-ledger corruption,
schema rejection, explicit retry, logical backup/restore, private object recovery and retained-data
uninstall/reinstall. Browser fixtures resolve the current Google Fonts hosts
explicitly because the frontend currently loads their style sheets. This test
egress is separate from application policy.
The storage scenario replaces SeaweedFS Pods, checks retained bytes, then restores
ready media and an accepted, unprocessed import together with the database.
Consumers must finish that restored submission once, using its original receipt.
Distributed checks additionally use OpenKruise and the Temporal Worker Controller
to qualify handover, crash recovery, workflow promotion/rollback, drained-version
retirement and optional role autoscaling. Native generation and routing evidence
must confirm promotion; Helm completing alone is insufficient. The retirement
exercise shortens the configurable post-drain delay, while retaining Temporal's
native drainage detection.
The autoscaling fixture retains the chart's normal CPU requests and uses a
600-millicore CPU scaling target, independent of those reservations. The completed
upgrade rehearsal removes its isolated namespace before distributed tests, so its
databases and storage do not consume later rollout/surge capacity on the four-CPU
runner. The autoscaling exercise queues twelve maintenance jobs with consumption
paused, verifies one deduplicated external value and three ready replicas, then
interrupts metrics export. Resume consumption while demand is unavailable.
Counts must hold beyond the stabilization interval. Restore export and require
reduction and a switch back to fixed counts on the original Deployment.
Use these settings only in an isolated fixture.
The ordered removal scenario keeps Temporal reachable while native worker
finalizers complete, checks retained data and shared controller identities,
then reinstalls and explicitly resumes the retained reconciliation Schedule.

The Compose restore scenario restores Pleey and Temporal's persistence/visibility
databases into a fresh server. One queued job and one abandoned active attempt
must survive the backup in their original states and complete after recovery
under their original IDs. It verifies preserved receipts, invalidated sessions,
paused party recovery and rejection of an old-epoch workflow whose first execution
occurs after restoration. Ephemeral Valkey and routing state are rebuilt. Native
Schedule queries establish engine readiness before application consumers start.

Browser tests select source exports through their test runner. Native Node
qualification commands use built package exports instead. Failed chart runs
retain the per-job logs alongside cluster diagnostics in the CI artifact.

The reviewed custom-resource schemas in [`charts/schemas`](../../../charts/schemas)
come from the pinned CloudNativePG and Gateway API CRDs, converted with
kubeconform's official `openapi2jsonschema` command. Update them with the
corresponding prerequisite versions; missing schemas fail qualification.

Release publication consumes the exact qualified archive and image digests.
`release-manifest.json`, Compose image settings and Helm image settings must all
identify those same artifacts. No publication step rebuilds the chart.

## Remote test installation

Finish implementation before scheduling real-world checks. Use a dedicated
remote HTTPS origin, a separate database, test identities and installation
secrets. Keep production credentials and data out of the test installation.
Use the same origin throughout the two-build check.

Select a successful [main CI run](https://github.com/cloud-native-aixmarseille/pleey/actions/workflows/main-ci.yml)
for the completed revision. From an empty directory on the maintainer's machine,
use [GitHub CLI](https://cli.github.com/manual/gh_run_download) with repository
read access and `jq`. Set `RUN_ID` to the numeric run ID and `REVISION` to the
full expected commit SHA. The two artifacts must come from the same attempt.

```sh
(
  set -eu
  repo=cloud-native-aixmarseille/pleey
  run=$(gh api "repos/$repo/actions/runs/$RUN_ID")
  attempt=$(printf '%s\n' "$run" | jq -er --arg sha "$REVISION" '
    select(.path == ".github/workflows/main-ci.yml" and .event == "push"
      and .head_branch == "main" and .head_sha == $sha and .conclusion == "success")
    | .run_attempt')
  gh run download "$RUN_ID" --repo "$repo" --name "qualified-release-$RUN_ID-$attempt"
  gh run download "$RUN_ID" --repo "$repo" --name "qualified-chart-$RUN_ID-$attempt"
  jq -e --arg sha "$REVISION" --arg repo "https://github.com/$repo" '
    .source.revision == $sha and .source.repository == $repo' release-manifest.json
  test -s "pleey-$(jq -er .version release-manifest.json).tgz"
)
```

Stop on any error and retry from an empty directory. The
[packaging workflow](../../../.github/workflows/__helm-ci.yml)
retains these files for seven days. If the selected attempt lacks either
artifact, use a complete successful run for that revision. Save the manifest
and deployment files together before expiry. Transfer only the required
files to the remote host. Keep GitHub credentials on the maintainer's machine.

| Target                        | Files to use on the remote installation                                                                  |
| ----------------------------- | -------------------------------------------------------------------------------------------------------- |
| [Compose](./compose.md)       | Use `pleey-deployment.tar.gz` and `compose.images.env`.                                                  |
| [Kubernetes](./kubernetes.md) | Use the downloaded `pleey-*.tgz` as `CHART_ARCHIVE` with `helm-images.json` and the installation values. |

Verify the deployed image digests against `release-manifest.json`. Check the
HTTPS address from Wi-Fi and mobile data before starting the
[phone session](#manual-phone-test-record). Record the commit and actual
frontend digest. A build from `main` uses a SHA-based version. The
[release workflow](../../../.github/workflows/release.yml) builds with the
planned release version, so the two builds can have different digests even
at the same commit. Keep evidence specific to the build tested.

## Installed application

Record the release commit, web image digest, public origin, browser and OS
versions, device, session type, observed results and failures. Use isolated
test accounts and parties. Never attach credentials, invitation details or
session tokens. Follow [ADR 0036](../architecture/adr/0036-add-an-installable-pwa-with-conservative-updates.md)
and the [user instructions](../../usage/installation.md).

1. Run `scripts/run-browser-tests.sh e2e test:ci` and
   `scripts/run-usage-docs.sh check` against the built images. Inspect the
   deployed HTTPS origin for redirects, manifest and icon responses, effective
   CSP, private response caching and service-worker registrations. Check the
   release history of that origin before retiring a separately deployed worker.
   Record cold and repeat player transfers and answer feedback from
   `game-delivery.spec.ts`.
2. On real iPhone Safari, Android Chrome and a supported desktop browser, check
   both languages, narrow screens, keyboard and screen-reader access. Dismiss
   an offer and continue playing. Install through the available browser UI,
   launch from the OS, verify the home page and remove the app. Check a prior
   shortcut and the one-time replacement procedure where needed.
3. Repeat with a registered user and a guest in a password-protected party.
   Record whether the browser shares its session with the installed window.
   Confirm access only with valid membership. Verify deliberate controller
   takeover, password-free reattachment for admitted players, sign-out and
   revocation. Test a new admission separately.
4. On both phones switch apps for 30 seconds and for more than five minutes
   during live play. Degrade the connection, interrupt a submitted answer
   before confirmation and reconnect. Verify pending feedback, one durable
   result, correct scores and no forced reload. A simulated viewport cannot
   establish OS suspension, cookie sharing or removal behavior.
5. Exercise a [compatible web update](./recovery.md#compatible-web-updates)
   with an installed window and a tab open, suspended and reconnecting.
   Load a previously unused route from the earlier build. Test a missing chunk
   separately from an incompatible runtime response. Confirm that only the
   latter reports a required update, and that timed play or an unresolved
   command blocks the reload action. Once safe, explicitly reload and verify
   the new build and the same app identity.

Keep actual device and two-release evidence with the candidate. A green
browser job alone does not qualify an installed mobile release.

### Manual phone test record

One tester can run this session on a dedicated HTTPS installation. Use a
separate host screen and test one phone at a time. Both phones must reach the
same origin on Wi-Fi and mobile data. Keep the host connected while switching
networks on the phone. Start with a new private party and a test quiz with
known correct and incorrect answers. Use fresh participants for each phone.
Prepare the previous and candidate web builds for the update check. Use the
same origin for both builds so the installed app can find the update.

Copy the table into the release evidence. Include the tester, date and
candidate details from the [installed application procedure](#installed-application).
Repeat the recovery checks in the browser and the installed app. Enter the
observed result for each mode, including any failure or blocked step. Link
only sanitized evidence.

| Check                                                             | iPhone Safari | Android Chrome |
| ----------------------------------------------------------------- | ------------- | -------------- |
| Device, OS, browser version                                       | Pending       | Pending        |
| English and French, narrow layout, keyboard and screen reader     | Pending       | Pending        |
| Dismiss if offered, play in browser, install and launch home      | Pending       | Pending        |
| Compare signed-in sessions, sign out and verify revocation        | Pending       | Pending        |
| Reject a wrong password, admit a guest and reload without it      | Pending       | Pending        |
| Transfer control both ways with the same valid session            | Pending       | Pending        |
| Return after 30 seconds in another app                            | Pending       | Pending        |
| Return after over five minutes, check the current round and score | Pending       | Pending        |
| Switch networks before confirmation, reconnect and reconcile      | Pending       | Pending        |
| Verify safe updates and app identity with both builds             | Pending       | Pending        |
| Check the old shortcut where applicable and remove the app        | Pending       | Pending        |

Keep the party open across suspensions. Let timed rounds finish normally.
For the network test, interrupt the connection after tapping an answer and
before confirmation. If the reply arrived first, repeat with a fresh round.
After reconnecting, compare the player's result with the host's score after
reveal. A lost reply can also mean the answer never reached the server.
Confirm the displayed outcome matches the stored result and the player never
receives points twice.

If the browser and installed app use separate sessions, record that
observation, verify that separate sessions cannot inherit guest control and
test takeover using two views with the same valid identity.

Record the observed interruption length and network change for each run.
Log unsupported browser actions explicitly. Leave any untested or failed cases open.
