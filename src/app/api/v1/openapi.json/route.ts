import { NextResponse } from 'next/server'

// Спецификация OpenAPI 3.1 — служебный эндпоинт `GET /api/v1/openapi.json` (карта API, раздел 9).
// Полная спецификация основных групп эндпоинтов; Swagger UI — страница /api-docs.

const errorResponse = (description: string) => ({
  description,
  content: {
    'application/json': {
      schema: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', description: 'VALIDATION_ERROR | UNAUTHORIZED | FORBIDDEN | NOT_FOUND | CONFLICT | RATE_LIMITED | INTERNAL' },
              message: { type: 'string', description: 'Сообщение на русском языке' },
              details: { type: 'array', items: { type: 'object', properties: { field: { type: 'string' }, message: { type: 'string' } } } },
            },
          },
        },
      },
    },
  },
})

const okResponse = (description: string) => ({
  description,
  content: { 'application/json': { schema: { type: 'object' } } },
})

function authorized(path: string, method: string, tag: string, summary: string, body?: Record<string, unknown>) {
  return {
    [path]: {
      [method.toLowerCase()]: {
        tags: [tag],
        summary,
        security: [{ sessionCookie: [] }],
        ...(body ? { requestBody: { required: true, content: { 'application/json': { schema: body } } } } : {}),
        responses: {
          200: okResponse('Успешный ответ'),
          400: errorResponse('Ошибка валидации'),
          401: errorResponse('Не выполнен вход'),
          403: errorResponse('Недостаточно прав (модель прав: модуль × действие × область видимости)'),
          404: errorResponse('Не найдено'),
        },
      },
    },
  }
}

export function GET(): NextResponse {
  const spec = {
    openapi: '3.1.0',
    info: {
      title: 'CRM REST API',
      version: '1.0.0',
      description:
        'REST API CRM-системы (ТЗ §13: все эндпоинты под префиксом /api/v1). Аутентифицированные эндпоинты — cookie-сессия + CSRF (X-CSRF-Token для мутаций). Интеграционный эндпоинт — Bearer API-ключ. Все даты — ISO 8601 UTC; часовой пояс организации применяется при отображении. Изоляция данных — organization_id в каждой таблице.',
    },
    servers: [{ url: '/api/v1' }],
    security: [{ sessionCookie: [] }],
    components: {
      securitySchemes: {
        sessionCookie: {
          type: 'apiKey',
          in: 'cookie',
          name: 'crm_session',
          description: 'Собственные сессии: HttpOnly cookie с токеном, в БД — sha256-хеш. Для мутаций добавьте заголовок X-CSRF-Token (из cookie crm_csrf).',
        },
        bearerKey: {
          type: 'http',
          scheme: 'bearer',
          description: 'API-ключ вида ck_<шестнадцатеричное>, создаётся суперадмином в разделе «Интеграции».',
        },
      },
    },
    paths: {
      '/auth/login': {
        post: {
          tags: ['auth'],
          summary: 'Вход (email + пароль; Argon2id; rate-limit по email+IP)',
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { type: 'object', required: ['email', 'password'], properties: { email: { type: 'string' }, password: { type: 'string' } } } } },
          },
          responses: { 200: okResponse('Сессия установлена'), 400: errorResponse('Некорректные данные'), 429: errorResponse('Слишком много попыток — блокировка 15 минут') },
        },
      },
      '/auth/logout': authorized('/auth/logout', 'POST', 'auth', 'Выход (отзыв текущей сессии)'),
      '/auth/me': {
        get: {
          tags: ['auth'],
          summary: 'Текущий пользователь, организация и карта прав для интерфейса',
          responses: { 200: okResponse('user, organization, grants'), 401: errorResponse('Сессия недействительна') },
        },
      },
      '/auth/change-password': authorized('/auth/change-password', 'POST', 'auth', 'Смена собственного пароля (обязательная или добровольная)'),
      ...authorized('/contacts', 'GET', 'contacts', 'Список контактов: поиск, фильтры, сортировка, пагинация'),
      ...authorized('/contacts', 'POST', 'contacts', 'Создание контакта (предупреждение о дублях — GET /contacts/duplicates)', {
        type: 'object',
        required: ['firstName'],
        properties: { firstName: { type: 'string' }, lastName: { type: 'string' }, phone: { type: 'string' }, email: { type: 'string' }, companyId: { type: 'string' }, sourceId: { type: 'string' }, responsibleId: { type: 'string' } },
      }),
      ...authorized('/contacts/{id}', 'PATCH', 'contacts', 'Редактирование контакта'),
      ...authorized('/contacts/{id}', 'DELETE', 'contacts', 'Мягкое удаление (корзина)'),
      ...authorized('/contacts/{id}/restore', 'POST', 'contacts', 'Восстановление (проверка занятости телефона)'),
      ...authorized('/contacts/merge', 'POST', 'contacts', 'Объединение дублей (право contacts:bulk)', { type: 'object', required: ['primaryId', 'duplicateId'], properties: { primaryId: { type: 'string' }, duplicateId: { type: 'string' } } }),
      ...authorized('/contacts/import/analyze', 'POST', 'contacts', 'Импорт XLSX/CSV (≤10 МБ, ≤10 000 строк): шаг 1 — анализ файла', { type: 'object' }),
      ...authorized('/contacts/import/execute', 'POST', 'contacts', 'Импорт: шаг 2 — выполнение (SKIP/UPDATE/UPSERT)', { type: 'object' }),
      ...authorized('/companies', 'GET', 'companies', 'Список компаний'),
      ...authorized('/companies', 'POST', 'companies', 'Создание компании (ИНН 10/12, дедупликация)', { type: 'object', required: ['name'], properties: { name: { type: 'string' }, inn: { type: 'string' }, phone: { type: 'string' }, email: { type: 'string' } } }),
      ...authorized('/leads/kanban', 'GET', 'leads', 'Kanban-доска лидов (колонки по статусам, лимит карточек, фильтры)'),
      ...authorized('/leads', 'POST', 'leads', 'Создание лида (только в открытый статус; защита от дублей)', { type: 'object', required: ['title'], properties: { title: { type: 'string' }, clientName: { type: 'string' }, phone: { type: 'string' }, email: { type: 'string' }, statusId: { type: 'string' }, sourceId: { type: 'string' }, responsibleId: { type: 'string' } } }),
      ...authorized('/leads/bulk', 'PATCH', 'leads', 'Массовые операции (≤100: ответственный/этап)', { type: 'object', required: ['ids'], properties: { ids: { type: 'array', items: { type: 'string' } }, responsibleId: { type: 'string' }, statusId: { type: 'string' } } }),
      ...authorized('/leads/{id}/convert', 'POST', 'leads', 'Атомарная конвертация: компания → контакт → сделка (откат при сбое)', { type: 'object', properties: { pipelineId: { type: 'string' }, stageId: { type: 'string' }, dealTitle: { type: 'string' }, contactName: { type: 'string' } } }),
      ...authorized('/deals/kanban', 'GET', 'deals', 'Kanban-доска сделок выбранной воронки (суммы по колонкам)'),
      ...authorized('/deals', 'POST', 'deals', 'Создание сделки (только в открытый этап)', { type: 'object', required: ['title', 'stageId'], properties: { title: { type: 'string' }, amount: { type: 'number' }, contactId: { type: 'string' }, companyId: { type: 'string' }, stageId: { type: 'string' }, pipelineId: { type: 'string' } } }),
      ...authorized('/deals/{id}/move', 'PATCH', 'deals', 'Перемещение между этапами (drag-and-drop)', { type: 'object', required: ['stageId'], properties: { stageId: { type: 'string' } } }),
      ...authorized('/deals/{id}/close', 'POST', 'deals', 'Закрытие: успешно или проиграно (+ причина отказа)', { type: 'object', required: ['result'], properties: { result: { type: 'string', enum: ['WON', 'LOST'] }, lossReasonId: { type: 'string' } } }),
      ...authorized('/pipelines', 'GET', 'pipelines', 'Список воронок (всем аутентифицированным — для конвертации)'),
      ...authorized('/pipelines/settings', 'GET', 'pipelines', 'Управление воронками (право pipelines:manage)'),
      ...authorized('/pipelines/{id}/stages', 'POST', 'pipelines', 'Создание этапа (цвет, тип OPEN/WON/LOST)', { type: 'object', required: ['name'], properties: { name: { type: 'string' }, color: { type: 'string' }, kind: { type: 'string', enum: ['OPEN', 'WON', 'LOST'] } } }),
      ...authorized('/activities', 'GET', 'activities', 'Список дел (статус PLANNED/IN_PROGRESS/DONE/CANCELED/OVERDUE)'),
      ...authorized('/activities', 'POST', 'activities', 'Создание дела (тип, время, напоминание, связи)', { type: 'object', required: ['title', 'typeId', 'startAt'], properties: { title: { type: 'string' }, typeId: { type: 'string' }, startAt: { type: 'string', description: 'ISO 8601 UTC' }, endAt: { type: 'string' }, reminderAt: { type: 'string' }, leadId: { type: 'string' }, dealId: { type: 'string' } } }),
      ...authorized('/activities/{id}/complete', 'POST', 'activities', 'Завершение дела'),
      ...authorized('/activities/{id}/reschedule', 'POST', 'activities', 'Перенос дела (дата/время/напоминание; напоминание сработает заново)', { type: 'object', required: ['startAt'], properties: { startAt: { type: 'string' } } }),
      ...authorized('/activities/calendar-kanban', 'GET', 'calendar', 'Календарный Kanban: колонки-дни (1–14, по умолчанию 7), карточки по времени'),
      ...authorized('/calendar', 'GET', 'calendar', 'Календарь: view=day|week|month|list, date, фильтры по сотруднику/типу, includeCompleted'),
      ...authorized('/notifications', 'GET', 'notifications', 'Уведомления пользователя + счётчик непрочитанных (колокольчик опрашивает раз в 60 с)'),
      ...authorized('/notifications/{id}/read', 'POST', 'notifications', 'Отметить уведомление прочитанным'),
      ...authorized('/notifications/read-all', 'POST', 'notifications', 'Отметить все уведомления прочитанными'),
      ...authorized('/users', 'GET', 'users', 'Список пользователей (право users:view)'),
      ...authorized('/users', 'POST', 'users', 'Создание пользователя (суперадмин: пароль сгенерирован или указан)', { type: 'object', required: ['email'], properties: { email: { type: 'string' }, firstName: { type: 'string' }, lastName: { type: 'string' }, roleIds: { type: 'array', items: { type: 'string' } } } }),
      ...authorized('/users/{id}/block', 'POST', 'users', 'Блокировка (мгновенно отзывает сессии)'),
      ...authorized(
        '/users/{id}/permissions',
        'PUT',
        'users',
        'Индивидуальные разрешения (ALLOW/DENY перекрывают роли)',
        {
          type: 'object',
          properties: {
            permissions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  module: { type: 'string' },
                  action: { type: 'string' },
                  state: { type: 'string', enum: ['ALLOW', 'DENY'] },
                  scope: { type: 'string', enum: ['ALL', 'DEPARTMENT', 'OWN'] },
                },
              },
            },
          },
        },
      ),
      ...authorized('/roles', 'GET', 'roles', 'Роли организации'),
      ...authorized(
        '/roles/{id}/permissions',
        'PUT',
        'roles',
        'Матрица прав роли целиком (9 модулей x 8 действий x 3 области)',
        {
          type: 'object',
          properties: {
            permissions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  module: { type: 'string' },
                  action: { type: 'string' },
                  scope: { type: 'string', enum: ['ALL', 'DEPARTMENT', 'OWN'] },
                },
              },
            },
          },
        },
      ),
      ...authorized('/settings/organization', 'GET', 'settings', 'Настройки организации (таймзона, валюта, распределение лидов)'),
      ...authorized('/settings/organization', 'PUT', 'settings', 'Изменение настроек (право settings:manage)', { type: 'object', properties: { name: { type: 'string' }, timezone: { type: 'string' }, leadDistributionMode: { type: 'string', enum: ['ROUND_ROBIN', 'FIXED_USER', 'MANUAL'] }, defaultResponsibleId: { type: 'string' } } }),
      ...authorized('/settings/lead-statuses', 'GET', 'settings', 'Статусы лидов (справочник — всем аутентифицированным)'),
      ...authorized('/api-keys', 'GET', 'settings', 'Список API-ключей (право settings:manage)'),
      ...authorized('/api-keys', 'POST', 'settings', 'Создание API-ключа — секрет показывается один раз', { type: 'object', required: ['name'], properties: { name: { type: 'string' }, rateLimitPerMin: { type: 'number' } } }),
      ...authorized('/api-keys/{id}/revoke', 'POST', 'settings', 'Отзыв ключа'),
      ...authorized('/integration-logs', 'GET', 'settings', 'Логи интеграционных запросов (только чтение)'),
      ...authorized('/settings/distribution', 'POST', 'settings', 'Правило распределения лидов по источнику', { type: 'object', required: ['sourceId', 'mode'], properties: { sourceId: { type: 'string' }, mode: { type: 'string', enum: ['ROUND_ROBIN', 'FIXED_USER', 'MANUAL'] }, fixedUserId: { type: 'string' } } }),
      ...authorized('/audit', 'GET', 'audit', 'Журнал аудита (только чтение; изменение записей запрещено)'),
      ...authorized('/history', 'GET', 'audit', 'История сущности (entityType + entityId) для карточек'),
      '/integrations/leads': {
        post: {
          tags: ['integrations'],
          summary: 'Публичный приём лидов с внешних сайтов (ТЗ §14)',
          description:
            'Порядок обработки: Bearer-ключ → rate-limit (429) → валидация (400) → идемпотентность (Idempotency-Key → сохранённый результат) → дедупликация (телефон/email у лида в открытом статусе → 200 duplicate) → создание (статус «Новый», receivedAt) → распределение по правилам → лог + аудит + уведомление ответственному → 201.',
          security: [{ bearerKey: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    name: { type: 'string', description: 'Имя клиента (обязательно, если нет телефона)' },
                    phone: { type: 'string', example: '+7 999 000-00-00' },
                    email: { type: 'string', example: 'test@example.com' },
                    company: { type: 'string' },
                    message: { type: 'string', description: 'Комментарий к лиду' },
                    source: { type: 'string', description: 'Название источника (например, домен сайта); создаётся при первом использовании' },
                  },
                },
                examples: {
                  'Заявка с сайта': {
                    value: {
                      name: 'Иван',
                      phone: '+79990000000',
                      email: 'test@example.com',
                      company: 'ООО Компания',
                      message: 'Интересует коммерческое предложение',
                      source: 'website',
                    },
                  },
                },
              },
            },
          },
          responses: {
            201: okResponse('Лид создан: { leadId, duplicate: false, status: "created", responsibleId }'),
            200: okResponse('Дубль или повтор (идемпотентность): { leadId, duplicate: true, status: "duplicate"|"idempotent" }'),
            400: errorResponse('Ошибка валидации (телефон/email, тело > 16 КБ)'),
            401: errorResponse('Недействительный или отозванный ключ'),
            429: errorResponse('Превышен лимит запросов (по умолчанию 60/мин, настраивается)'),
          },
        },
      },
    },
  }
  return NextResponse.json(spec, { headers: { 'Cache-Control': 'no-store' } })
}
