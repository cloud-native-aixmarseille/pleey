# Deploy Pleey

Use the deployment assets attached to a Pleey release. `release-manifest.json`
identifies the exact source revision, role image digests, supported architectures
and database schema. Install all role images from that same release.

- [Compose](./compose.md) runs on a Docker host with configured worker counts.
- [Kubernetes](./kubernetes.md) uses the `pleey` umbrella Helm chart and supports
  [optional worker autoscaling](./kubernetes.md#optional-worker-autoscaling).
- [Recovery](./recovery.md) covers maintenance, failed migrations and backups.
- [Qualification](./qualification.md) covers release checks and
  [testing a build from main](./qualification.md#remote-test-installation).

Published Pleey images are public. Installers do not need a Docker Hardened
Images account. Maintainers building the images need a free Docker account
with access to `dhi.io`; CI uses a scoped token.

The [minimal installation](./compose.md#minimal-installation) needs PostgreSQL
and one realtime process, which can host multiple parties. HTTP, realtime and
ordinary workers can run separately or together in the bundle image.

Choose [optional capabilities](./compose.md#optional-capabilities) at startup.
Email needs SMTP. Enable [file storage](./compose.md#file-storage) for media,
imports or both. Provision Valkey if you enable CAPTCHA, distributed parties
or both.

To spread parties across realtime workers, use the distributed setup for
[Compose](./compose.md#distributed-parties) or
[Kubernetes](./kubernetes.md#distributed-parties). It uses separate processes,
Temporal and fleet control. Each party still has one authoritative worker.
Kubernetes can also [scale ordinary worker pools](./kubernetes.md#ordinary-jobs)
independently of distributed parties.

Keep database and object-storage backups together with their release manifest,
deployment configuration and recoverable secrets. Secrets are provisioned
outside Helm rendering. Installing or updating the application never generates
replacement credentials.
