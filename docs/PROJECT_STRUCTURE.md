# Структура проекта (§26: исходный код, структура)

CRM-система — модульный монолит на Next.js 16 (App Router): backend — Route Handlers
`/api/v1`, бизнес-логика — `src/modules/*` (без HTTP-зависимостей), интерфейс — SPA
с hash-маршрутизацией. Один деплой, одна БД (PostgreSQL 16).

```
├── prisma/
│   ├── schema.prisma            # 33 таблицы, 10 enum, мультитенантность organizationId
│   ├── migrations/              # 4 миграций (история схемы, применяются `prisma migrate deploy`)
│   └── seed.ts                  # идемпотентный seed: организация, роли, статусы лидов, воронка,
│                                # типы дел, источники, причины отказа
├── src/
│   ├── app/
│   │   ├── page.tsx             # SPA-обёртка (AppRoot, hash-роутинг)
│   │   ├── api/
│   │   │   ├── health/route.ts  # health-check для Docker
│   │   │   └── v1/              # REST API (§13 ТЗ): auth, users, roles, permissions,
│   │   │                        # contacts (+import/merge/export), companies, leads (+kanban/convert),
│   │   │                        # deals (+move/close), pipelines, loss-reasons, activities, activity-types,
│   │   │                        # calendar, comments, history, audit, notifications, settings,
│   │   │                        # api-keys, integration-logs, integrations/leads (публичный), openapi.json
│   │   └── api-docs/page.tsx    # Swagger UI (спецификация — /api/v1/openapi.json)
│   ├── modules/                 # бизнес-логика (сервисы, DTO, правила)
│   │   ├── users/  roles/       # учётные записи, роли, индивидуальные права, кэш прав
│   │   ├── contacts/            # контакты, дедупликация, объединение, импорт Excel/CSV
│   │   ├── companies/ deals/    # компании; сделки и воронки
│   │   ├── leads/               # лиды, Kanban, конвертация
│   │   ├── activities/          # дела, календарь, Kanban-календарь
│   │   ├── comments/ settings/  # комментарии; организация, статусы лидов, воронки
│   │   └── integrations/        # API-ключи, приём лидов с сайтов, распределение, логи
│   ├── lib/                     # инфраструктура: db (Prisma + tenant-расширение), auth (Argon2id,
│   │                            # сессии), api (defineRoute), permissions (модель прав), audit,
│   │                            # rate-limit, timezone, phone, reminder-worker
│   ├── components/              # React-интерфейс: activities, contacts, companies, deals, leads,
│   │                            # settings, layout, views + shadcn/ui
│   ├── hooks/                   # use-session (права UI), use-hash-route
│   └── instrumentation.ts       # старт фонового воркера напоминаний
├── scripts/                     # create-superadmin.ts (CLI), stage*-api-test.py (233 проверки)
├── deploy/                      # Dockerfile, docker-compose.yml, nginx.conf, .env.example,
│                                # scripts/install.sh / update.sh / backup.sh / restore.sh
├── docs/                        # документация (§26: 15 артефактов — см. docs/README.md)
└── download/                    # поставляемые документы: архитектура, E2E-сценарии §22
```

**Принципы слоёв:**

1. `app/api/v1/*` — только HTTP: парсинг (`zod`), вызов сервиса, стандартные ошибки.
2. `src/modules/*` — бизнес-правила, транзакции, аудит; не знают о HTTP.
3. `src/lib/*` — инфраструктура: доступ к данным с автоматической изоляцией
   организаций (Prisma Client Extension — все запросы скопированы по `organizationId`),
   аутентификация, права, аудит.

**Ключевые файлы безопасности:** `src/lib/auth.ts` (Argon2id, сессии: sha256-токен в БД,
cookie `crm_session` HttpOnly, CSRF `crm_csrf` + `X-CSRF-Token`), `src/lib/permissions.ts`
(9 модулей × 8 действий × 3 области видимости; deny-приоритет; кэш по `authVersion`).
