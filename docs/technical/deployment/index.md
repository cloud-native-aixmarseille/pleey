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

PostgreSQL is required. HTTP, realtime and ordinary jobs have separate runtime
images; the bundle image can assemble those roles in one process. Exactly one
realtime instance owns parties in this release. Distributed parties and worker
autoscaling are not available yet.

Email, media, imports and CAPTCHA are optional startup capabilities. Disabled
email needs no SMTP service, disabled media needs no object storage, and disabled
CAPTCHA needs no Valkey. Installers choose the capabilities and configure their
providers without changing application code. The minimal Compose installation
uses only PostgreSQL as its application data service.

Keep database and object-storage backups together with their release manifest,
deployment configuration and recoverable secrets. Secrets are provisioned
outside Helm rendering. Installing or updating the application never generates
replacement credentials.
