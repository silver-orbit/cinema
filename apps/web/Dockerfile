# syntax=docker/dockerfile:1.20
# Build context is the repo root.
ARG NODE_IMAGE=node:24.22-alpine

# Keeps only cinema-web and the workspace packages it depends on.
FROM ${NODE_IMAGE} AS pruner
WORKDIR /repo
COPY . .
RUN --mount=type=cache,target=/root/.npm npx --yes turbo@2.11.13 prune cinema-web --docker

# Installs from package.json files only, so source edits keep this layer cached.
FROM ${NODE_IMAGE} AS deps
WORKDIR /repo
COPY --from=pruner /repo/out/json/ ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit

# Hot reload target for docker/compose.local.yaml.
FROM deps AS dev
COPY --from=pruner /repo/out/full/ ./
# Not a workspace dependency, so prune drops it; the client is generated from it.
COPY --from=pruner /repo/apps/api/openapi.json ./apps/api/openapi.json
WORKDIR /repo/apps/web
EXPOSE 5173
HEALTHCHECK --interval=5s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:5173/ || exit 1
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--strictPort"]

FROM dev AS build
ARG VITE_API_BASE=/api/v1
ENV VITE_API_BASE=${VITE_API_BASE}
RUN npm run build

FROM nginx:1.31-alpine AS runner
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
EXPOSE 80
