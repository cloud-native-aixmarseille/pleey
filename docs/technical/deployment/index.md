# Deploy Pleey

Use the deployment assets attached to a Pleey release. `release-manifest.json`
identifies the exact source revision, role image digests, supported architectures
and database schema. Install all role images from that same release.

- [Compose](./compose.md) runs one installation on a Docker host.
- [Kubernetes](./kubernetes.md) uses the `pleey` umbrella Helm chart.
- [Recovery](./recovery.md) covers maintenance, failed migrations and backups.
- [Qualification](./qualification.md) describes the release checks.

Published Pleey images are public. Installers do not need a Docker Hardened
Images account. Maintainers building the images need a free Docker account
with access to `dhi.io`; CI uses a scoped token.

The current release requires PostgreSQL, Valkey, private S3-compatible storage
and SMTP delivery. The current backend is one HTTP/realtime process. Its chart
requires one replica; this release does not provide distributed parties or
worker autoscaling. Do not configure multiple HTTP replicas to work around that
constraint. Later capability and runtime decisions are implementation plans,
not settings available in this release.

Keep database and object-storage backups together with their release manifest,
deployment configuration and recoverable secrets. Secrets are provisioned
outside Helm rendering. Installing or updating the application never generates
replacement credentials.
