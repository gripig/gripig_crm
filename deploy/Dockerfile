# CRM — production-образ приложения (ТЗ §21, архитектура раздел 15).
# Multi-stage: полный toolchain только на этапе сборки; в рантайме — standalone-выход Next.js.

# ─── 1. Сборка ───
FROM node:22-alpine AS builder
WORKDIR /app

# Зависимости: prisma нужен для генерации клиента при сборке
COPY package.json ./
RUN npm install --no-audit --no-fund

COPY prisma ./prisma
RUN npx prisma generate

COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# ─── 2. Рантайм ───
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

# Непривилегированный пользователь
RUN addgroup -S crm && adduser -S crm -G crm

# Standalone-сервер Next.js (server.js + минимизированный node_modules)
COPY --from=builder --chown=crm:crm /app/.next/standalone ./
COPY --from=builder --chown=crm:crm /app/.next/static ./.next/static
COPY --from=builder --chown=crm:crm /app/public ./public

# Клиент Prisma для миграций при старте (npx prisma migrate deploy)
COPY --from=builder --chown=crm:crm /app/node_modules/prisma ./node_modules/prisma
COPY --from=builder --chown=crm:crm /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=builder --chown=crm:crm /app/node_modules/.bin/prisma ./node_modules/.bin/prisma
COPY --from=builder --chown=crm:crm /app/prisma ./prisma

# Каталог загружаемых файлов
RUN mkdir -p /app/uploads && chown -R crm:crm /app/uploads
ENV UPLOAD_DIR=/app/uploads

USER crm
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]

# ─── 3. Одноразовые CLI-задачи (create-superadmin и т.п.) ───
# Запуск: docker compose run --rm cli scripts/create-superadmin.ts --email ... --password ...
FROM oven/bun:1-alpine AS cli
WORKDIR /app

# Движки Prisma на alpine требуют openssl
RUN apk add --no-cache openssl

# ВАЖНО: версия Prisma зафиксирована той же, что в package.json.
# Установка без версии тянет Prisma 7, несовместимый со схемой:
# в 7-й версии удалён генератор prisma-client-js.
ARG PRISMA_VERSION="^6.11.1"

COPY prisma ./prisma
COPY src/lib ./src/lib
COPY src/modules ./src/modules
COPY scripts ./scripts
COPY package.json ./

RUN bun install --no-save "@prisma/client@$PRISMA_VERSION" "prisma@$PRISMA_VERSION" "@node-rs/argon2@^2.2.2" 2>/dev/null \
    || npm install --no-audit --no-fund "@prisma/client@$PRISMA_VERSION" "prisma@$PRISMA_VERSION" "@node-rs/argon2@^2.2.2"
# bunx resolves the local pinned binary from node_modules/.bin
RUN bunx prisma generate

ENTRYPOINT ["bun"]

