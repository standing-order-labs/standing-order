# syntax=docker/dockerfile:1
#
# Standing Order keeper image. Build from the repository root so the npm
# workspace (root package.json + package-lock.json) is in the build context:
#
#   docker build -f apps/keeper/Dockerfile -t standing-order-keeper .
#
# Configuration comes from environment variables at run time (see
# apps/keeper/README.md). No .env file or secret is copied into the image.

ARG NODE_VERSION=22

# ---------------------------------------------------------------- build stage
FROM node:${NODE_VERSION}-bookworm-slim AS build
WORKDIR /app

# Install the keeper workspace's dependencies from the lockfile first so this
# layer is cached until a manifest changes.
COPY package.json package-lock.json ./
COPY apps/keeper/package.json apps/keeper/
RUN npm ci --workspace apps/keeper --include-workspace-root=false

COPY apps/keeper/tsconfig.json apps/keeper/
COPY apps/keeper/src apps/keeper/src
RUN npm run build -w apps/keeper

# -------------------------------------------------------------- runtime stage
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/keeper/package.json apps/keeper/
RUN npm ci --workspace apps/keeper --include-workspace-root=false --omit=dev \
  && npm cache clean --force

COPY --from=build /app/apps/keeper/dist apps/keeper/dist

# State lives on a volume so the cursor survives container replacement. The
# directory is created here, owned by the unprivileged user, so a fresh named
# volume inherits that ownership. The heartbeat goes to /tmp: it is only
# meaningful inside the running container.
RUN mkdir -p /data && chown node:node /data
ENV KEEPER_STATE_PATH=/data/keeper-state.json \
    KEEPER_HEARTBEAT_PATH=/tmp/keeper-heartbeat
VOLUME ["/data"]

# The keeper only needs outbound HTTPS to the RPC endpoint; run unprivileged
# (the base image's `node` user, uid 1000), never as root.
USER node
WORKDIR /app/apps/keeper

# Unhealthy when no tick has finished for three poll intervals
# (POLL_INTERVAL_SECONDS, default 60). The start period covers the first tick,
# which can include the bootstrap event scan. In `--once` runs the container
# exits before the check matters.
HEALTHCHECK --interval=30s --timeout=10s --start-period=5m --retries=1 \
  CMD ["node", "dist/healthcheck.js"]

# Same entrypoint as `npm run start` / `npm run once`, but reading configuration
# from the container environment instead of `--env-file=.env`.
# Pass `--once` after the image name for a single pass (useful for cron).
ENTRYPOINT ["node", "dist/index.js"]

# Commit the image was built from, logged at startup next to the package
# version so bug reports name the exact build:
#   docker build --build-arg GIT_COMMIT=$(git rev-parse --short HEAD) -f apps/keeper/Dockerfile .
# Declared last so a new commit doesn't invalidate the cached layers above.
ARG GIT_COMMIT=""
ENV GIT_COMMIT=${GIT_COMMIT}
