# Multi-stage Cloud Run Dockerfile for Mathematics in Motion — Gemini Tutor Service
# Build from repository root so `shared/contracts.ts` is available:
#   docker build -f prototypes/gemini-tutor/Dockerfile -t math-in-motion-tutor .

FROM node:22-slim AS builder
WORKDIR /workspace

# Copy shared contracts and prototype manifest first for Docker layer caching
COPY shared/contracts.ts ./shared/contracts.ts
COPY prototypes/gemini-tutor/package.json prototypes/gemini-tutor/package-lock.json* ./prototypes/gemini-tutor/

WORKDIR /workspace/prototypes/gemini-tutor
RUN npm ci || npm install

COPY prototypes/gemini-tutor/tsconfig.json ./
COPY prototypes/gemini-tutor/server ./server
COPY prototypes/gemini-tutor/client ./client
COPY prototypes/gemini-tutor/public ./public

RUN npm run build

FROM node:22-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

COPY prototypes/gemini-tutor/package.json prototypes/gemini-tutor/package-lock.json* ./
RUN npm ci --omit=dev || npm install --omit=dev

COPY --from=builder /workspace/prototypes/gemini-tutor/dist ./dist
COPY --from=builder /workspace/prototypes/gemini-tutor/public ./public

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/prototypes/gemini-tutor/server/index.js"]
