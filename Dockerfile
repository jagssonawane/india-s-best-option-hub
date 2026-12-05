# syntax=docker/dockerfile:1.7
#
# Mr. Chartist Options Terminal for the traderssuite. Two images from one file:
#   target web    nginx (unprivileged, :8080): the SPA, plus /api, /health and /ws forwarded to the proxy
#   target proxy  Node (:4002): proxy-server.mjs and its server/ folder, with `ws` as the only dependency
# Use docker-compose.yml. Secrets (Dhan keys) are never baked in: they come from .env at runtime.

ARG NODE_VERSION=22-alpine

# ── build: the SPA, then the production dependencies for the proxy ──
FROM node:${NODE_VERSION} AS build
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts: no install scripts from the dependency tree run during the build.
RUN npm ci --no-audit --no-fund --ignore-scripts
COPY . .
# "/" = same origin: nginx forwards /api and /ws to the proxy.
ARG VITE_PROXY_URL=/
ARG VITE_DATA_MODE=
ARG VITE_SITE_URL=
ENV VITE_PROXY_URL=${VITE_PROXY_URL} VITE_DATA_MODE=${VITE_DATA_MODE} VITE_SITE_URL=${VITE_SITE_URL}
RUN npm run build && npm prune --omit=dev --no-audit --no-fund --ignore-scripts

# ── proxy ──
FROM node:${NODE_VERSION} AS proxy
ENV NODE_ENV=production PROXY_PORT=4002 PROXY_HOST=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json /app/proxy-server.mjs ./
COPY --from=build --chown=node:node /app/server ./server
# Every file the proxy writes (last-good cache, audit log, trading lock, snapshots) is under .cache.
RUN mkdir -p /app/.cache && chown node:node /app/.cache
USER node
EXPOSE 4002
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PROXY_PORT}/health" || exit 1
CMD ["node", "proxy-server.mjs"]

# ── web (last stage, so a plain `docker build .` gives the web image) ──
FROM nginxinc/nginx-unprivileged:1.29-alpine AS web
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
