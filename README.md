# CRM-система (Node.js + PostgreSQL + Next.js)

Полнофункциональная CRM по мастер-спецификации: контакты, компании, лиды (Kanban,
конвертация), сделки с настраиваемыми воронками, дела и календарь (4 режима +
календарный Kanban), гибкие роли и права (9 модулей × 8 действий × 3 области),
импорт контактов из Excel/CSV, приём заявок с сайтов через API, журнал аудита.
Интерфейс полностью на русском. Мультитенантность: `organizationId` во всех
таблицах (готовность к SaaS).

Полный индекс документации: [docs/README.md](docs/README.md)
(15 артефактов поставки §26: схема БД, API, установка, обновление, бэкап,
управление пользователями и ролями, тестирование, ограничения, SaaS-архитектура).

## Стек

- **Backend/FRONTEND:** Next.js 16 (App Router), TypeScript, React 19, Tailwind 4, shadcn/ui
- **БД:** PostgreSQL 17 (Prisma ORM, 33 таблицы, миграции)
- **Безопасность:** Argon2id, собственные сессии (HttpOnly cookie), CSRF, rate-limit входа
- **Порты dev:** приложение `3000`, PostgreSQL `5433`

## Быстрый старт (разработка, без root и без Docker)

```bash
npm install          # или bun install

# поднять встроенный PostgreSQL 17 (бинарники берутся из node_modules,
# при первом запуске создаются кластер crm/crmdev и БД crm на порту 5433)
npm run db:push      # pg-up + prisma generate + migrate deploy + seed

# создать первого суперадмина (email/пароль — из .env)
npm run create:superadmin

npm run dev          # → http://localhost:3000
```

`.env.example` — шаблон переменных окружения (`DATABASE_URL`, `SESSION_SECRET`,
`SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD`). В архиве лежит готовый dev-`.env`.

Скриншоты интерфейса: [docs/screens/](docs/screens/).
Протокол 20 E2E-сценариев §22: [docs/CRM_E2E_сценарии_22.md](docs/CRM_E2E_сценарии_22.md).

## Продакшен (Ubuntu 24.04, Docker, Nginx, HTTPS)

```bash
sudo bash deploy/scripts/install.sh    # Docker, .env, сборка, запуск, суперадмин
```

Обновление, резервное копирование и восстановление: `deploy/scripts/{update,backup,restore}.sh`,
инструкции — [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Служебные скрипты

- `scripts/pg-install.sh` — копирует бинарники PostgreSQL из node_modules в `db/pgbin`
- `scripts/pg-up.sh` — запускает dev-PostgreSQL (без root, порт 5433)
- `scripts/with-env.sh` — исполняет команду с переменными из `.env`
- `scripts/stage*-api-test.py` — API-тесты этапов 2–8
- `scripts/create-superadmin.ts` — CLI создания суперадмина
