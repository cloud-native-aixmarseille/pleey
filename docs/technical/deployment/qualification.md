# Release qualification

Use the tools pinned in [`mise.toml`](../../../mise.toml). The shared repository
linter runs first. Workspace checks use the frozen pnpm lockfile, build public
package exports, enforce dependency-cruiser and Biome boundaries, and run the
existing Vitest suites. Native AMD64 and ARM64 runners qualify the production
images, including Sharp, FFmpeg, FFprobe, resource limits and migration closure.
CodeQL analyzes application and tooling sources; generated `coverage/` report
assets are excluded from source analysis and retained as test artifacts.
Copied native dependencies retain Debian package metadata and copyright notices.
The build preserves libraries already supplied by the hardened base, except
explicit security package updates in the image recipe. Those updates copy full
package contents and replace both native package inventories; they add no runtime
shell or package manager. Image scans
on both architectures must discover FFmpeg and its codec libraries in worker, bundle and
upgrade images. HTTP/realtime images must exclude those processing dependencies; scanning only
the base image's package inventory is insufficient.
OpenDAL's native binding must load on both architectures. Preserve its Apache-2.0
and bundled MPL-2.0 notices in the deployed dependency tree. Image qualification
checks those notices alongside native file operations and image/audio/video processing.
The public frontend image also runs Compose's media proxy with its separate
configuration. Both use the same scanned Nginx runtime and pinned distribution
security fixes, so a separate upstream image cannot bypass that qualification.

`scripts/run-browser-tests.sh` creates a disposable production Compose project
with random secrets, private HTTPS and a TLS-enabled mail capture service.
It seeds only its own database. Production images contain no seed executable.
The script removes its containers, data volumes and private files on exit and
retains useful failure diagnostics. `scripts/run-usage-docs.sh` uses that same
boundary for guide validation and screenshot capture.
The same import/reload/media/game journey also runs with
`PLEEY_TEST_STORAGE_PROVIDER=filesystem scripts/run-browser-tests.sh e2e test:ci tests/features/game-delivery.spec.ts`.
That installation mounts a persistent directory and starts no S3 service.

`scripts/with-test-storage.sh pnpm test:ci` supplies private SeaweedFS for the
native S3 cases and removes that test service afterward. Set
`PLEEY_TEST_DATABASE_URL` to an isolated PostgreSQL server; fixtures create and
drop their own databases. The opt-in mixed-load gate is
`PLEEY_RUN_LOAD_TESTS=true pnpm --filter @pleey/e2e test:contracts contracts/party-processing-load.spec.ts`.
It measures the approved 200-player answer bursts while native imports, image
processing and guest retirement share a bounded database pool. Run it with the
native worker toolchain on declared resources, without unrelated build/test loads.
The distributed 2,500/2,650-player gates belong to Phase 04.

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
