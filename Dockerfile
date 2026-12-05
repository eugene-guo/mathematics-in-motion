# Multi-stage Cloud Run Dockerfile for Mathematics in Motion (Unified Client + Server)
# Build from repository root:
#   docker build -t math-in-motion .

FROM node:22-slim AS client-builder
WORKDIR /workspace

COPY shared/contracts.ts ./shared/contracts.ts
COPY client/package.json client/package-lock.json* ./client/

WORKDIR /workspace/client
RUN npm ci || npm install

COPY client/ ./
RUN npm run build

FROM node:22-slim AS server-builder
WORKDIR /workspace

COPY shared/contracts.ts ./shared/contracts.ts
COPY server/package.json server/package-lock.json* ./server/

WORKDIR /workspace/server
RUN npm ci || npm install

COPY server/tsconfig.json ./
COPY server/src ./src
COPY server/scripts ./scripts
RUN npm run build

FROM node:22-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080
ENV CLIENT_DIST_DIR=/app/client/dist

# Install production-only server dependencies
COPY --chown=node:node server/package.json server/package-lock.json* ./server/
WORKDIR /app/server
RUN npm ci --omit=dev || npm install --omit=dev

# Copy compiled server + built frontend static assets with non-root ownership
COPY --chown=node:node --from=server-builder /workspace/server/dist ./dist
COPY --chown=node:node --from=client-builder /workspace/client/dist /app/client/dist

USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/server/src/index.js"]
