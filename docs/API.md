# Документация API

Базовый префикс: **`/api/v1`** (ТЗ §13). Формат — JSON, кодировка UTF-8.

**Спецификация OpenAPI 3.1:** `GET /api/v1/openapi.json`
**Swagger UI:** страница **`/api-docs`** (Try-it-out для интерактивных запросов)

## Аутентификация

| Способ | Где применяется | Механика |
|---|---|---|
| Cookie-сессия | все аутентифицированные эндпоинты | `crm_session` HttpOnly; в БД хранится sha256-хеш токена; TTL 12 ч активности + абсолютные 30 дней; отзыв — `POST /auth/logout` или удаление сессий администратором |
| CSRF | все мутации (POST/PUT/PATCH/DELETE) | заголовок `X-CSRF-Token` = значение cookie `crm_csrf` (получается при `GET /auth/me`) |
| Bearer API-ключ | `POST /integrations/leads` | `Authorization: Bearer ck_…`; ключ создаёт суперадмин в разделе «Интеграции» |

## Формат ошибок (единый)

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Проверьте правильность заполнения полей",
             "details": [{ "field": "title", "message": "Укажите название дела" }] } }
```

Коды: `VALIDATION_ERROR` 400 · `UNAUTHORIZED` 401 · `FORBIDDEN` 403 · `NOT_FOUND` 404 ·
`CONFLICT` 409 · `RATE_LIMITED` 429 · `INTERNAL` 500.

## Карта эндпоинтов

| Группа | Эндпоинты |
|---|---|
| `auth` | `POST /auth/login` · `POST /auth/logout` · `GET /auth/me` · `POST /auth/change-password` |
| `users` | CRUD · `POST /{id}/block` · `POST /{id}/unblock` · `POST /{id}/reset-password` · `GET/DELETE /{id}/sessions` · `PUT /{id}/roles` · `PUT /{id}/permissions` · `GET /users/options` |
| `roles` | CRUD · `PUT /{id}/permissions` (матрица) · `GET /permissions/catalog` |
| `contacts` | CRUD · `POST /{id}/restore` · `POST /merge` · `GET /duplicates` · `GET /export?format=xlsx\|csv` · импорт: `POST /import/analyze` → `POST /import/execute` → `GET /import/{id}` (+`?download=1`) |
| `companies` | CRUD · `GET /{id}` (карточка со связями) · `GET /duplicates` |
| `leads` | CRUD · `GET /kanban` · `PATCH /bulk` · `POST /{id}/convert` |
| `deals` | CRUD · `GET /kanban` · `PATCH /bulk` · `PATCH /{id}/move` · `POST /{id}/close` |
| `pipelines` | `GET /` · управление: `GET/POST /pipelines/settings`, `POST /{id}/stages`, `POST /{id}/stages/reorder`, `POST /pipelines/reorder`, удаление этапа требует `targetStageId` |
| `loss-reasons` | CRUD |
| `activities` | CRUD · `POST /{id}/complete` · `POST /{id}/cancel` · `POST /{id}/reschedule` |
| `calendar` | `GET ?view=day\|week\|month\|list&date=` · `GET /activities/calendar-kanban?start=&days=` |
| `activity-types` | `GET` (справочник, 6 типов) |
| `comments` | `GET/POST ?entityType=&entityId=` · `PATCH/DELETE /{id}` |
| `history` | `GET ?entityType=&entityId=` — история карточки |
| `audit` | `GET` — единый журнал (только чтение) |
| `notifications` | `GET /` (+`unreadCount`) · `POST /{id}/read` · `POST /read-all` |
| `settings` | `GET/PUT /organization` · `GET/POST /settings/lead-statuses` (+reorder, delete) · `GET /settings/lead-statuses` — справочник |
| `api-keys` | `GET /` · `POST /` (секрет показывается один раз) · `POST /{id}/revoke` |
| `integration-logs` | `GET` — логи интеграций (только чтение) |
| `settings/distribution` | `GET/POST/DELETE` — правила распределения лидов по источнику |
| `lead-sources` | `GET` (справочник) |
| служебные | `GET /api/health` · `GET /openapi.json` |
| **публичный** | `POST /integrations/leads` — приём заявок с сайтов (Bearer) |

## Примеры

**Вход и запрос с CSRF:**

```bash
curl -c cookies.txt http://host/api/v1/auth/me > /dev/null        # получаем crm_csrf
curl -b cookies.txt -X POST http://host/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -H "X-CSRF-Token: $(grep crm_csrf cookies.txt | awk '{print $7}')" \
  -d '{"email":"admin@company.ru","password":"…"}'
```

**Создание лида:**

```bash
curl -b cookies.txt -X POST http://host/api/v1/leads \
  -H "Content-Type: application/json" -H "X-CSRF-Token: $CSRF" \
  -d '{"title":"Заявка с сайта: доставка","phone":"+7 912 345-67-89","statusId":"…"}'
```

**Заявка с внешнего сайта (Bearer):**

```bash
curl -X POST http://host/api/v1/integrations/leads \
  -H "Authorization: Bearer ck_…" \
  -H "Idempotency-Key: form-12345" \
  -H "Content-Type: application/json" \
  -d '{"name":"Иван","phone":"+79990000000","email":"test@example.com","source":"website"}'
# 201 {"leadId":"…","duplicate":false,"status":"created","responsibleId":"…"}
```

**Права:** каждый эндпоинт проверяет право сервером (`модуль × действие`), списки и записи
фильтруются по области видимости (ALL/DEPARTMENT/OWN). Кэш прав инвалидируется по
`authVersion` при любом изменении ролей/индивидуальных прав — без перезапуска сервера.
