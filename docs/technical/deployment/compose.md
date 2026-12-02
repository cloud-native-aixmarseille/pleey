# Production Compose

Download the release's deployment bundle and `compose.images.env` into the same
directory. Extract the bundle. Keep installation settings and secrets outside
the extracted release files so replacing artifacts cannot replace credentials.

Create `installation.env` with your own paths, domain and SMTP provider:

```dotenv
PLEEY_HOST=play.example.com
PLEEY_PUBLIC_ORIGIN=https://play.example.com
PLEEY_TRUSTED_PROXY_CIDRS=172.30.50.0/24
PLEEY_SECRETS_DIRECTORY=/srv/pleey/secrets
PLEEY_STORAGE_DIRECTORY=/srv/pleey/media
PLEEY_SMTP_HOST=smtp.example.com
PLEEY_SMTP_PORT=587
PLEEY_SMTP_SECURE=false
PLEEY_SMTP_FROM=Pleey <noreply@example.com>
```

Choose a dedicated proxy CIDR that does not overlap your host or other Docker
networks. DNS must resolve the public domain to this host. Ports 80 and 443 are
published; provider services stay on private Docker networks. Supply a valid
certificate for the public domain as `tls.crt` and `tls.key`. Certificate renewal
is managed outside the application bundle; recreate the gateway after rotation.

Create the persistent media directory owned by UID/GID 1000. Keep the parent
secrets directory private. Compose file secrets retain host permissions, so
their files must be readable by the corresponding non-root container users;
a private parent directory with individually readable mounted files is one
supported arrangement. Do not commit credentials or put them in environment
examples, image layers or command history.

Provision these files in the secrets directory:

| Files                                                      | Contents                                                                                                    |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `postgres-password`, `database-url`                        | Matching password and `postgresql://pleey:PASSWORD@postgres:5432/pleey` URI; URL-encode password characters |
| `jwt-secret`, `jwt-refresh-secret`, `cap-secret`           | Independent cryptographically random secrets of at least 32 bytes                                           |
| `smtp-user`, `smtp-password`                               | Provider credentials; empty files when the provider requires neither                                        |
| `valkey-url`                                               | `redis://pleey:PASSWORD@valkey:6379` with the provisioned Valkey password                                   |
| `valkey.conf`                                              | Native Valkey configuration below                                                                           |
| `storage-access-key`, `storage-secret-key`, `storage.json` | Matching native SeaweedFS S3 credentials                                                                    |
| `tls.crt`, `tls.key`                                       | The gateway certificate chain and matching private key                                                      |

Valkey is private and uses its native ACL configuration:

```text
bind 0.0.0.0
protected-mode no
save ""
appendonly no
user default reset on nopass -@all +ping
user pleey on >PROVISIONED_PASSWORD ~* &* +@all
```

`storage.json` uses SeaweedFS's native `identities` format with one credential
pair and the required `Read`, `Write`, `List`, `Tagging` and bucket-administration
permissions. The bundled mini server creates the private `pleey-media` bucket.
Both runtime credential files must match that identity. Public media requests
pass through the signed-read proxy; anonymous origin reads must remain disabled.

The bundled storage API uses HTTP only on the private network. The browser
origin and media delivery use HTTPS. `MEDIA_REQUIRE_HTTPS=false` reflects the
private storage hop; it does not change public gateway TLS or recovery-link
validation. See [media access](../development/backend/operations.md#quiz-media-operations).

```sh
docker compose --env-file installation.env --env-file compose.images.env \
  -f docker/compose/production.yaml pull
docker compose --env-file installation.env --env-file compose.images.env \
  -f docker/compose/production.yaml up -d --wait --wait-timeout 240
```

The migration task completes before HTTP startup; the HTTP schema gate verifies
committed migration history before accepting traffic. Check `logs backend-migrate`
and `logs backend-http` if readiness fails. Console logs and health work without
an OpenTelemetry collector. Export to an existing collector with
`PLEEY_OTLP_ENDPOINT` when needed.

For updates, enter maintenance, take a verified recovery set, replace the release
bundle and image settings, then recreate the migration task and application with
`up -d --force-recreate --wait`. Keep the same Compose project identity and data
paths. A normal `down` preserves the database volume; `down --volumes` destroys
it. Never use development seed or test scripts against this installation.
