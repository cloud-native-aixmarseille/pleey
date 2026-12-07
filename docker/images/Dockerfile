# syntax=docker/dockerfile:1
FROM dhi.io/node:26.14.0-debian13@sha256:c20350296f22c621dfe9dea5fc50d149721b6261c20a1862e069caf076ab2b47 AS node-runtime

FROM dhi.io/node:26.14.0-debian13-dev@sha256:822eaea8d315dfbf3c19deb79c6fd129fb569fd617b04649b1f958955eb27b6d AS tooling

# hadolint ignore=DL3002
USER 0
WORKDIR /workspace
ENV PNPM_HOME=/opt/pnpm
ENV PATH=/opt/pnpm:$PATH
RUN corepack enable pnpm
# Native processing binaries are copied only into worker, bundle and upgrade images.
# hadolint ignore=DL3008
RUN apt-get update && apt-get install -y --no-install-recommends init-system-helpers \
    && apt-get install -y --no-install-recommends ffmpeg util-linux dumb-init \
    libssl3t64=3.5.10-1~deb13u1 openssl-provider-legacy=3.5.10-1~deb13u1 \
    && rm -rf /var/lib/apt/lists/*

FROM tooling AS dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY application/backend/src/modules/games/package.json ./application/backend/src/modules/games/
COPY application/backend/src/modules/identity/package.json ./application/backend/src/modules/identity/
COPY application/backend/src/modules/media/package.json ./application/backend/src/modules/media/
COPY application/backend/src/modules/parties/package.json ./application/backend/src/modules/parties/
COPY application/backend/src/modules/themes/package.json ./application/backend/src/modules/themes/
COPY application/backend/src/modules/workspaces/package.json ./application/backend/src/modules/workspaces/
COPY application/backend/src/platform/bootstrap/package.json ./application/backend/src/platform/bootstrap/
COPY application/backend/src/platform/capabilities/package.json ./application/backend/src/platform/capabilities/
COPY application/backend/src/platform/jobs/package.json ./application/backend/src/platform/jobs/
COPY application/backend/src/platform/configuration/package.json ./application/backend/src/platform/configuration/
COPY application/backend/src/platform/file-storage/package.json ./application/backend/src/platform/file-storage/
COPY application/backend/src/platform/database/package.json ./application/backend/src/platform/database/
COPY application/backend/src/platform/primitives/package.json ./application/backend/src/platform/primitives/
COPY application/backend/src/platform/telemetry/package.json ./application/backend/src/platform/telemetry/
COPY application/backend/src/runtimes/realtime/package.json ./application/backend/src/runtimes/realtime/
COPY application/backend/src/runtimes/worker/package.json ./application/backend/src/runtimes/worker/
COPY application/backend/src/runtimes/admin/package.json ./application/backend/src/runtimes/admin/
COPY application/backend/src/runtimes/http/package.json ./application/backend/src/runtimes/http/
COPY application/upgrade/package.json ./application/upgrade/
COPY docker/images/backend-realtime/package.json ./docker/images/backend-realtime/
COPY docker/images/backend-worker/package.json ./docker/images/backend-worker/
COPY docker/images/backend-bundle/package.json ./docker/images/backend-bundle/
COPY docker/images/backend-admin/package.json ./docker/images/backend-admin/
COPY docker/images/backend-http/package.json ./docker/images/backend-http/
COPY docker/images/upgrade/package.json ./docker/images/upgrade/
COPY application/frontend/package.json ./application/frontend/
COPY application/domain/package.json ./application/domain/
COPY e2e/package.json ./e2e/
COPY .github/actions/determine-pr-checks/package.json ./.github/actions/determine-pr-checks/
RUN --mount=type=cache,id=pleey-pnpm-store,target=/workspace/.cache/pnpm-store \
    pnpm install --frozen-lockfile

FROM dependencies AS source
COPY . .

FROM source AS build
RUN pnpm build
RUN --mount=type=cache,id=pleey-pnpm-store,target=/workspace/.cache/pnpm-store \
    for role in http realtime worker bundle admin; do \
      pnpm --filter "@pleey/image-backend-$role" --prod deploy "/deploy/backend-$role"; \
    done \
    && pnpm --filter @pleey/image-upgrade --prod deploy /deploy/upgrade
COPY --from=node-runtime / /runtime-base/
RUN sh docker/images/copy-runtime-packages.sh /security-runtime /runtime-base libssl3t64 openssl-provider-legacy \
    && sh docker/images/copy-native-runtime.sh /init-runtime /runtime-base /usr/bin/dumb-init \
    && sh docker/images/copy-native-runtime.sh /media-runtime /runtime-base /usr/bin/ffmpeg /usr/bin/ffprobe /usr/bin/prlimit

# Common runtime metadata and containment; each image receives only its own pnpm deployment.
FROM node-runtime AS backend-base
COPY --from=build /security-runtime/ /
ARG APP_VERSION=dev
ARG SOURCE_REVISION
ENV NODE_ENV=production APP_VERSION=${APP_VERSION}
LABEL org.opencontainers.image.source="https://github.com/cloud-native-aixmarseille/pleey" \
    org.opencontainers.image.version=${APP_VERSION} \
    org.opencontainers.image.revision=${SOURCE_REVISION}
WORKDIR /app
USER 1000:1000

FROM backend-base AS serving-runtime
COPY --from=build /init-runtime/ /
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=130s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:'+ (process.env.PORT || 3000) +'/ready',{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
ENTRYPOINT ["/usr/bin/dumb-init", "--"]
CMD ["node", "dist/main.js"]

FROM serving-runtime AS backend-http
COPY --from=build --chown=1000:1000 /deploy/backend-http/ ./

FROM serving-runtime AS backend-realtime
COPY --from=build --chown=1000:1000 /deploy/backend-realtime/ ./
EXPOSE 3001

FROM serving-runtime AS backend-worker
COPY --from=build /media-runtime/ /
COPY --from=build --chown=1000:1000 /deploy/backend-worker/ ./

FROM serving-runtime AS backend-bundle
COPY --from=build /media-runtime/ /
COPY --from=build --chown=1000:1000 /deploy/backend-bundle/ ./
EXPOSE 3001

FROM backend-base AS upgrade
COPY --from=build /media-runtime/ /
COPY --from=build --chown=1000:1000 /deploy/upgrade/ ./
CMD ["node", "dist/main.js"]

FROM backend-base AS backend-admin
COPY --from=build --chown=1000:1000 /deploy/backend-admin/ ./
ENTRYPOINT ["node", "dist/main.js"]

FROM nginx:1.31.10-alpine@sha256:7fc0fb4af7bf006aeb31aea88069976060f8f0a0a86b667126742cc17f4e31ae AS frontend-web
# Apply distribution fixes released after the upstream image; scan and promote
# this exact built image for both static web and Compose media delivery.
RUN apk add --no-cache busybox=1.37.0-r32 busybox-binsh=1.37.0-r32 \
    libcrypto3=3.5.10-r0 libssl3=3.5.10-r0 libxml2=2.13.9-r5 ssl_client=1.37.0-r32
ARG APP_VERSION=dev
ARG SOURCE_REVISION
LABEL org.opencontainers.image.source="https://github.com/cloud-native-aixmarseille/pleey" \
    org.opencontainers.image.version=${APP_VERSION} \
    org.opencontainers.image.revision=${SOURCE_REVISION}
COPY --from=build /workspace/application/frontend/dist/ /usr/share/nginx/html/
COPY docker/images/frontend-web/nginx.conf /etc/nginx/nginx.conf
USER 101:101
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=5s --start-period=5s --retries=3 \
    CMD ["wget", "-q", "--spider", "http://127.0.0.1:8080/healthz"]
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]

FROM source AS dev
ENV NODE_ENV=development
CMD ["pnpm", "--filter", "@pleey/image-backend-http", "start:dev"]

FROM build AS ci
CMD ["pnpm", "test:ci"]

FROM mcr.microsoft.com/playwright:v1.65.2-noble@sha256:d25b33f3d4d72b7cdc149823ebe8ced8df5d9cd2ceb543cfc92e1bfac071d2e5 AS e2e
COPY --from=tooling /usr/bin/node /usr/local/bin/node
COPY --from=tooling /usr/lib/nodejs/corepack/ /opt/corepack/
COPY --from=build /workspace/ /workspace/
WORKDIR /workspace
RUN node /opt/corepack/dist/corepack.js enable pnpm --install-directory /usr/local/bin \
    && pnpm --version && node --version \
    && pnpm --filter @pleey/upgrade exec tsc -p development/tsconfig.seed.json
ENV NODE_OPTIONS=--conditions=pleey-source
WORKDIR /workspace/e2e
CMD ["pnpm", "test:smoke"]
