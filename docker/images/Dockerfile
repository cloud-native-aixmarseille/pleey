# syntax=docker/dockerfile:1
FROM dhi.io/node:26.14.0-debian13@sha256:6f16981930549a2566f40704a89f93fa9aba484d9dcc97d60923296abc311745 AS node-runtime

FROM dhi.io/docker:29.10.2-debian13-cli@sha256:655a906f8207ee97d8c8ecd6d0c957c90e66bd751f17bbc878ac123c4fefc217 AS docker-cli

FROM dhi.io/node:26.14.0-debian13-dev@sha256:731a494d72c1d0bcc92b08a32a17d98206ba4e2aa5ddcd55fc51f6fef414d397 AS tooling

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
COPY application/backend/src/runtimes/coordination/package.json ./application/backend/src/runtimes/coordination/
COPY application/backend/src/runtimes/fleet-control/package.json ./application/backend/src/runtimes/fleet-control/
COPY application/upgrade/package.json ./application/upgrade/
COPY docker/images/backend-realtime/package.json ./docker/images/backend-realtime/
COPY docker/images/backend-worker/package.json ./docker/images/backend-worker/
COPY docker/images/backend-bundle/package.json ./docker/images/backend-bundle/
COPY docker/images/backend-admin/package.json ./docker/images/backend-admin/
COPY docker/images/backend-http/package.json ./docker/images/backend-http/
COPY docker/images/backend-coordination/package.json ./docker/images/backend-coordination/
COPY docker/images/backend-fleet-control/package.json ./docker/images/backend-fleet-control/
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
    for role in http realtime worker bundle admin coordination fleet-control; do \
      pnpm --filter "@pleey/image-backend-$role" --prod deploy "/deploy/backend-$role"; \
    done \
    && pnpm --filter @pleey/image-upgrade --prod deploy /deploy/upgrade \
    && node scripts/prepare-native-deployments.mjs /deploy
# The named volume must contain the mountpoint before Traefik mounts it read-only.
RUN mkdir -p /deploy/routes && echo '{}' > /deploy/routes/base.yaml
COPY --from=node-runtime / /runtime-base/
RUN sh docker/images/copy-native-runtime.sh /init-runtime /runtime-base /usr/bin/dumb-init \
    && sh docker/images/copy-native-runtime.sh /media-runtime /runtime-base /usr/bin/ffmpeg /usr/bin/ffprobe /usr/bin/prlimit

# Common runtime metadata and containment; each image receives only its own pnpm deployment.
FROM node-runtime AS backend-base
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

FROM serving-runtime AS backend-coordination
COPY --from=build --chown=1000:1000 /deploy/backend-coordination/ ./

FROM serving-runtime AS backend-fleet-control
COPY --from=build --chown=1000:1000 /deploy/routes/ /var/lib/pleey/routes/
COPY --from=docker-cli /usr/bin/docker /usr/local/bin/docker
COPY --from=docker-cli /usr/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose
COPY --from=docker-cli /opt/docker/.license.txt /usr/share/doc/docker/LICENSE.txt
COPY --from=build --chown=1000:1000 /deploy/backend-fleet-control/ ./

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

FROM dhi.io/nginx:1.31.11-debian13@sha256:098bb10f664f3e72d4762c61c54fc3f248a7d752c878b1aa0775b63a993d992d AS nginx-runtime

# Docker, Compose and the Helm test use wget to probe the same Nginx image.
FROM tooling AS frontend-probe
COPY docker/images/copy-native-runtime.sh ./
RUN --mount=type=bind,from=nginx-runtime,target=/nginx-base \
    apt-get update && apt-get install -y --no-install-recommends wget=1.25.0-2 \
    && rm -rf /var/lib/apt/lists/* \
    && sh copy-native-runtime.sh /probe /nginx-base /usr/bin/wget

FROM nginx-runtime AS frontend-web
COPY --from=frontend-probe /probe/ /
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
COPY --from=docker-cli /usr/bin/docker /usr/local/bin/docker
COPY --from=docker-cli /usr/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose
COPY --from=docker-cli /opt/docker/.license.txt /usr/share/doc/docker/LICENSE.txt
RUN mkdir -p /var/lib/pleey/routes && echo '{}' > /var/lib/pleey/routes/base.yaml
ENV NODE_ENV=development
CMD ["pnpm", "--filter", "@pleey/image-backend-http", "start:dev"]

FROM build AS ci
CMD ["pnpm", "test:ci"]

FROM mcr.microsoft.com/playwright:v1.66.1-noble@sha256:6e51ecafc37cbc4a35e851b5610767561f89e7f0de7d2e91032b74a24f854199 AS e2e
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
