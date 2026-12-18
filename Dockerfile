# syntax=docker/dockerfile:1
# Timothy: simulador de WhatsApp + CRM. Sem servicos externos obrigatorios:
# sem DATABASE_URL o app usa PGlite persistido em /app/.data/pg.
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-bookworm-slim AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY --from=deps /app/node_modules ./node_modules
COPY next.config.mjs next-env.d.ts tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PGLITE_DIR=/app/.data/pg
COPY --from=builder /app/package.json /app/package-lock.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/next.config.mjs ./next.config.mjs
RUN mkdir -p /app/.data && chown -R node:node /app/.data
USER node
EXPOSE 3000
VOLUME ["/app/.data"]
CMD ["./node_modules/.bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
