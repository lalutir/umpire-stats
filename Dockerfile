# Production image for knhb-statistieken. Build from the repo root:
#   docker build -t knhb-statistieken .
#
# Runtime contract (deploy/docker-compose.yml): listens on :3000, SQLite file at /data/app.db
# (a volume), runs as a non-root user, and the root filesystem may be read-only. The app writes
# only to /data and /tmp.

# Stage 1: production dependencies only (better-sqlite3, drizzle-orm, @node-rs/argon2, zod).
FROM node:22-bookworm-slim AS prod-deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
# --ignore-scripts (also set in .npmrc): the "prepare" script needs svelte-kit, a devDependency, and
# npm would otherwise try to compile better-sqlite3 with node-gyp. It ships a prebuilt binary and
# this image has no compiler.
RUN npm ci --omit=dev --ignore-scripts

# Stage 2: build the SvelteKit app (adapter-node output in /app/build).
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

# Stage 3: runtime. No toolchain, no sources, no devDependencies.
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DATABASE_PATH=/data/app.db \
    ATTACHMENTS_DIR=/data/attachments \
    BODY_SIZE_LIMIT=80M
WORKDIR /app

# The data directory must belong to the runtime user before it becomes a volume, so a fresh
# named volume inherits that ownership.
RUN mkdir -p /data && chown node:node /data

# package.json is needed at runtime: it carries "type": "module" for build/index.js.
COPY package.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/build ./build
# SQL migrations, found relative to WORKDIR (./drizzle). The server applies the pending ones when
# it starts (a failing migration stops it) and the owner CLI (build/scripts/create-user.js, built
# by `npm run build`) applies them before it creates a user.
COPY drizzle ./drizzle

# Application files stay root-owned and read-only for the node user.
USER node
VOLUME /data
EXPOSE 3000

# The healthcheck lives in deploy/docker-compose.yml.
CMD ["node", "build"]
