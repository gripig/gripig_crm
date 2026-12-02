# Документация CRM — индекс артефактов §26

ТЗ §26 требует 15 итоговых артефактов. Ниже — где находится каждый.

| # | Артефакт §26 | Где находится |
|---|---|---|
| 1 | Полный исходный код | Репозиторий проекта (`src/`, `prisma/`, `scripts/`, `deploy/`) |
| 2 | Структура проекта | [docs/PROJECT_STRUCTURE.md](PROJECT_STRUCTURE.md) |
| 3 | Схема базы данных | [docs/DATABASE.md](DATABASE.md) — 33 таблицы + 10 enum, сгенерировано из `prisma/schema.prisma` |
| 4 | Все миграции | `prisma/migrations/` (история схемы; применяются `prisma migrate deploy`) |
| 5 | Документация API | [docs/API.md](API.md) + Swagger UI `/api-docs` + OpenAPI `/api/v1/openapi.json` |
| 6 | Инструкция установки | [docs/DEPLOYMENT.md](DEPLOYMENT.md) §1 + `deploy/scripts/install.sh` |
| 7 | Инструкция обновления | [docs/DEPLOYMENT.md](DEPLOYMENT.md) §2 + `deploy/scripts/update.sh` |
| 8 | Инструкция резервного копирования | [docs/DEPLOYMENT.md](DEPLOYMENT.md) §3 + `deploy/scripts/backup.sh` |
| 9 | Инструкция восстановления | [docs/DEPLOYMENT.md](DEPLOYMENT.md) §4 + `deploy/scripts/restore.sh` |
| 10 | Инструкция управления пользователями | [docs/ADMIN_GUIDE.md](ADMIN_GUIDE.md) — раздел «Пользователи» |
| 11 | Инструкция управления ролями и правами | [docs/ADMIN_GUIDE.md](ADMIN_GUIDE.md) — раздел «Роли и права» |
| 12 | Результаты тестирования | [docs/TESTING.md](TESTING.md) + протокол `CRM_E2E_сценарии_22.md` |
| 13 | Перечень реализованных функций | [docs/FEATURES.md](FEATURES.md) |
| 14 | Перечень известных ограничений | [docs/LIMITATIONS.md](LIMITATIONS.md) |
| 15 | Описание архитектуры для будущего SaaS | [docs/SAAS_ARCHITECTURE.md](SAAS_ARCHITECTURE.md) |

Дополнительные документы поставки (в `download/`):

- **`CRM_Архитектура_v1.md`** — архитектурное проектирование (Этап 1): модель данных,
  модель прав, карта API, алгоритм интеграционного эндпоинта, план этапов с критериями
  приёмки и **журнал выполнения этапов 2–9**.
- **`CRM_E2E_сценарии_22.md`** — протокол 20 сквозных сценариев §22 и чек-листы.
- **`screens/`** — скриншоты интерфейса по этапам (десктоп + мобильный 390px).

## Быстрый старт (сводка)

```bash
git clone <репозиторий> crm && cd crm
sudo bash deploy/scripts/install.sh      # Docker, .env, сборка, запуск, суперадмин
# → http://ваш-домен.ru  (HTTPS — по инструкции шага 6 установщика)
```
