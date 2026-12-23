# File storage and durable processing

Media and imports share one configured storage adapter. With both disabled,
serving roles require no storage service, credentials or consumers. Imports can run while
media is disabled. Change capabilities through configuration and restart the
affected roles; accepted submissions and existing references remain stored.

Release upgrades with retained media require a durable destination before
activation, including when media delivery is disabled. See
[maintenance and recovery](../../deployment/recovery.md).

## Provider settings

Set `FILE_STORAGE_PROVIDER` to `s3` or `filesystem`. Provider selection never
changes application URLs or authorization. An unavailable provider fails the
operation; it does not switch storage.

| Provider      | Required settings                                                                                                                                                                       |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S3-compatible | `FILE_STORAGE_S3_ENDPOINT`, `FILE_STORAGE_S3_PUBLIC_ENDPOINT`, `FILE_STORAGE_S3_REGION`, `FILE_STORAGE_S3_BUCKET`, `FILE_STORAGE_S3_ACCESS_KEY_ID`, `FILE_STORAGE_S3_SECRET_ACCESS_KEY` |
| Filesystem    | `FILE_STORAGE_FILESYSTEM_ROOT`, an absolute dedicated persistent directory                                                                                                              |

Credentials accept the `_FILE` convention. S3 uses path-style addressing by
default; set `FILE_STORAGE_S3_VIRTUAL_HOST_STYLE=true` when the service requires
bucket hostnames. The public endpoint is the service origin, without the bucket
path. It must accept the signed Host/path/query unchanged. Use a direct service
endpoint or a proxy that preserves that signature; arbitrary CDN hostname
rewriting does not work.

`FILE_STORAGE_REQUIRE_HTTPS` defaults to true for browser delivery. Internal
storage may use HTTP on the isolated service network. Endpoint URLs cannot
contain credentials, query strings or fragments. `FILE_STORAGE_TIMEOUT_MS`
defaults to 30000 and accepts 1000-60000 milliseconds per native storage operation.
The [environment example](../../../../application/backend/.env.example) contains
the maintained settings.

The private bucket needs object read, write and delete permissions for
`staging/`, plus access to retained `quiz/` keys. Disable anonymous access and
public ACLs. Provision bucket administration separately from runtime credentials.
Do not configure age-based expiration of completed Pleey objects: old objects
can belong to unfinished submissions, current media or played parties.

Configure native incomplete-multipart cleanup on external S3 services with an
age cutoff of at least one day. The bundled SeaweedFS master uses its native
`s3.clean.uploads -timeAgo=24h` maintenance command. Preserve that maintenance
when customizing SeaweedFS configuration. Pleey aborts unfinished writes through
OpenDAL. Provider cleanup still covers process crashes and failed aborts.
Pleey only deletes a failed write's destination after its own conditional
close succeeded.

Filesystem storage requires an existing durable directory readable and writable by UID/GID 1000 on
every HTTP/worker process. Multiple hosts need a shared filesystem with working
file/directory synchronization and exclusive file creation. Startup fails when
the directory is missing. Accepted writes synchronize the file and its parent
directories up to the configured root. A node-local directory is suitable
only when all readers/writers stay on that node. Include file contents and
metadata in the installation's recovery set. OpenDAL stages writes under
`.pleey-writes/` inside the configured root. Keep this directory on the same
filesystem for atomic publication. After a crash, inspect leftover temporary
files only during maintenance with all writers stopped. No accepted reference
points inside this directory.

## Submission and processing

The browser assigns each submission a UUID before sending it. A lost response
or reload reconciles that same identifier; an explicit new attempt uses a new
identifier. Reusing an identifier with changed input is rejected. Status and
result access always require current permissions.

HTTP uploads private bounded input before committing the submission and native
pg-boss job together. The response reports `queued`; workers transition through
`processing` to `succeeded` or `failed`. Import publication is atomic across the
resource, items and result receipt. Media publication checks the current target,
permissions and pending replacement identity, so late results cannot overwrite
a newer upload.

Games selects the question media requirements and owns question attachment and
replacement. Themes selects theme requirements and owns asset publication.
Workspace and identity owners supply the access decisions. The shared media
pipeline receives an opaque target and an encoding profile, without importing
consumer policies or tables. Status receipts expose `targetKind` and `targetId`.

Runtime composition registers the owner implementations of `MediaPublication`
and `MediaAssetReferenceReader`. Their narrow native contracts participate in the
same transaction as the submission and file leases. Keep business decisions in
the owner's core and SQL in its adapter; preserve this transaction boundary when
adding a consumer. Follow [module ownership](../index.md#business-module-ownership).

Management views restore pending identifiers on reload, refresh status while
needed and stop automatic observation after five minutes. Users can resume
observation or make an explicit new submission after a terminal result. Leaving
the page does not cancel accepted work. Ordinary player gameplay does not poll
processing status.

| Budget             | Default / range                                                                                               |
| ------------------ | ------------------------------------------------------------------------------------------------------------- |
| Import input       | `PLAYABLE_CONTENT_IMPORT_MAX_FILE_SIZE_BYTES`: required when enabled, 1 byte-50 MiB; deployment default 5 MiB |
| Import item count  | `IMPORT_MAX_ITEMS`: 1000 default, 1-10000                                                                     |
| Import concurrency | `IMPORT_CONCURRENCY`: 1 default, 1-8 per process                                                              |
| Media upload       | At most 5 MiB, supported formats only                                                                         |
| Media concurrency  | `MEDIA_PROCESSING_CONCURRENCY`: 1-8 per process                                                               |
| Media deadline     | `MEDIA_PROCESSING_TIMEOUT_MS`: 1000-300000 milliseconds                                                       |
| Decoder memory     | `MEDIA_PROCESSING_MEMORY_LIMIT_MB`: 256-4096 MiB per active decoder                                           |
| S3 grant lifetime  | `MEDIA_ACCESS_TTL_SECONDS`: 60-900 seconds, deployment default 300                                            |

Sharp, FFmpeg, FFprobe and `prlimit` belong to worker and bundle images. The
worker waits for decoder capacity without consuming delivery retries. Include
the Node process, input/output buffers and every active decoder in the container
memory budget. Processing uses a bounded writable temporary directory and
terminates subprocesses on timeout or shutdown. See
[ADR 0018](../../architecture/adr/0018-support-media-on-quiz-questions.md) for the
accepted image/audio/video transformations.

`WORKER_QUEUES` selects comma-separated logical bindings: `maintenance`,
`email`, `imports`, `media`. Omit it to consume maintenance and all enabled
capabilities. A binding includes its native retry/failure/reconciliation queues;
do not split those across independently configured pools. Kubernetes defines
named pools under `backend.roles.worker.pools`. Keep one definition per enabled
binding. For distributed parties, reserve a separate `coordination` pool.
Budget simultaneous maxima, rollout overlap and shared database users as
described in [worker sizing and autoscaling](../../deployment/kubernetes.md#ordinary-jobs).

## Media delivery

Every read starts at `/api/media/:assetId` with the current session. Management
reads check current content access. Played question media keeps its existing
host/current-round audience; theme images are available to eligible participants
of a party whose saved theme references that asset. Import inputs have no browser
download route.

S3 GET returns a bounded signed redirect. Filesystem GET streams with
backpressure and cancellation. HEAD returns authorized metadata without reading
content. Single byte ranges are supported; malformed or multiple ranges fail.
Conditional `If-Range` reads stay in the application stream because provider
ETags differ from the stable application identity.

Responses use `Cache-Control: private, no-store`, `Vary: Cookie`, safe MIME types
and inline disposition. Keep caches disabled and signature query strings out of
access logs. S3 gateways must validate every read/range at the private origin.
GET grants cannot be replayed as HEAD. Permission changes prevent new grants,
but an issued grant remains usable until expiry and downloaded bytes cannot be
recalled.

## Retention and recovery

Uploads have a five-minute deadline. Unaccepted staging objects become eligible
for cleanup after one hour. Accepted input is retained through retries and
released only with a terminal receipt; released input and replaced temporary
output have a 24-hour grace period. Ready/current/played media stays protected.
The maintenance pool reclaims eligible files in batches of 50 each minute.
The sweep continues after a storage deletion fails and reports the failure for
retry. Claims rotate behind already expired inputs so a full batch of failures
cannot monopolize subsequent sweeps. Small staging/receipt metadata remains to
preserve submission reconciliation after the object is deleted.

The standalone upgrade command converts retained database-backed media before
activation, reusing the native processing adapter. Conversion preserves played
history and any pending replacement submission. Follow the
[upgrade procedure](../../deployment/recovery.md#upgrade-failure) for required
storage, interruption and rerun behavior.

Restore the matching database, complete object store/filesystem and required
storage metadata before starting consumers. Include retained staged inputs,
ready files and native queue state. Follow the
[coordinated recovery procedure](../../deployment/recovery.md); a provider
setting change alone never transfers files.

Deployment configuration and persistence examples:
[Compose](../../deployment/compose.md#optional-capabilities) and
[Kubernetes](../../deployment/kubernetes.md#values-and-secrets).
