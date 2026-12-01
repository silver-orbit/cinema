# syntax=docker/dockerfile:1.20
# Build context is the repo root.
ARG NODE_IMAGE=node:24.22-alpine

# Keeps only cinema-notification and the workspace packages it depends on.
FROM ${NODE_IMAGE} AS pruner
WORKDIR /repo
COPY . .
RUN --mount=type=cache,target=/root/.npm npx --yes turbo@2.11.13 prune cinema-notification --docker

# Installs from package.json files only, so source edits keep this layer cached.
FROM ${NODE_IMAGE} AS deps
WORKDIR /repo
COPY --from=pruner /repo/out/json/ ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit

# Hot reload target for docker/compose.local.yaml.
FROM deps AS dev
COPY --from=pruner /repo/out/full/ ./
WORKDIR /repo/apps/notification
ENV PORT=3002
HEALTHCHECK --interval=5s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/health" || exit 1
CMD ["npm", "run", "dev"]

FROM dev AS build
RUN npm run build

FROM ${NODE_IMAGE} AS runner
WORKDIR /repo
ENV NODE_ENV=production PORT=3002
COPY --from=pruner /repo/out/json/ ./
# Workspace packages are bundled into dist; their own dependencies are installed here.
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --omit=dev --install-strategy=hoisted --workspace apps/notification
COPY --from=build /repo/apps/notification/dist ./apps/notification/dist
WORKDIR /repo/apps/notification
# Commit of this build; /health reports it so deploys can be verified.
ARG GIT_SHA=dev
ENV GIT_SHA=${GIT_SHA}

USER node
EXPOSE ${PORT}
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/health" || exit 1
# Migrate before serving so every environment starts the same way. `exec` hands SIGTERM to Node.
CMD ["sh", "-c", "node dist/db/cli.js migrate && exec node dist/server.js"]
