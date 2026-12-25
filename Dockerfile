# ------------------------------------------------------------------------------------------

FROM node:24-slim AS base
WORKDIR /app
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
# onnxruntime-node's install script downloads its CUDA binaries on Linux x64 when nvcc is absent.
# The server never uses the CUDA provider, and that download can fail, so the install skips it.
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
# Copy dependency-related file
COPY package.json .
COPY pnpm-lock.yaml .
COPY pnpm-workspace.yaml .
COPY patches ./patches

RUN corepack enable
RUN corepack install --global pnpm@11.28.10

# ------------------------------------------------------------------------------------------

FROM base AS deps
# Install only prod deps
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --prod --frozen-lockfile

# ------------------------------------------------------------------------------------------

# Only /app/server and /app/dist leave this stage, so nothing platform-specific may be taken from it. It runs on
# the build platform, so a multi-platform build compiles the frontend once, natively. It starts from the image
# and repeats the instructions of `base`, because BuildKit ignores --platform on a FROM that names a stage.
FROM --platform=$BUILDPLATFORM node:24-slim AS builder
WORKDIR /app
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ENV ONNXRUNTIME_NODE_INSTALL_CUDA=skip
COPY package.json .
COPY pnpm-lock.yaml .
COPY pnpm-workspace.yaml .
COPY patches ./patches

RUN corepack enable
RUN corepack install --global pnpm@11.28.10

# Install including dev deps
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile
COPY . .
# Build-time flag, on by default. Vite bakes it into the frontend at `pnpm build`, so it can only be set
# here (`--build-arg`), not at container run time. The default lives here because .dockerignore keeps the
# repository's .env files out of the build context. `--build-arg VITE_RISU_LEGAL_CONFIGURED=` (empty) opts out
# and keeps the legal-documents notice.
# It exists only in this builder stage and is not carried into the runtime image.
ARG VITE_RISU_LEGAL_CONFIGURED=TRUE
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm build

# ------------------------------------------------------------------------------------------

FROM base AS runtime
WORKDIR /app

COPY package.json .
COPY --from=deps /app/node_modules /app/node_modules
COPY --from=builder /app/server ./server
COPY --from=builder /app/dist ./dist

ENV NODE_ENV=production
EXPOSE 6001

CMD ["node", "server/node/server.cjs"]

# ------------------------------------------------------------------------------------------

# Docker runner (docker-compose.runner.yml): the server and the schedule runner supervisor in one container,
# with Chromium as its own user and its sandbox on. It is not the default target.
FROM runtime AS runner
# The entry runs as root and starts the browser as uid and gid 10001 (RISU_RUNNER_CHROMIUM_UID and _GID). The
# profile folder is created here, owned by that user, so a fresh volume mounted on it arrives usable.
RUN apt-get update \
    && apt-get install -y --no-install-recommends chromium tini \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd -g 10001 risu \
    && useradd -u 10001 -g 10001 -M -d /nonexistent -s /usr/sbin/nologin risu \
    && mkdir -m 0700 /app/runner-profile \
    && chown 10001:10001 /app/runner-profile
ENV RISU_RUNNER_CHROMIUM_UID=10001 RISU_RUNNER_CHROMIUM_GID=10001
ENTRYPOINT ["/usr/bin/tini","--"]
CMD ["node","server/node/runnerContainer.cjs"]

# ------------------------------------------------------------------------------------------

# The default image: it must stay the last stage, because `docker build` without --target builds the last one.
FROM runtime AS server
CMD ["node", "server/node/server.cjs"]

# ------------------------------------------------------------------------------------------
