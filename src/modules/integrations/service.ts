import { randomBytes } from 'crypto'
import { org, prisma } from '@/lib/db'
import { sha256 } from '@/lib/auth'
import { isRateLimited } from '@/lib/rate-limit'
import { normalizePhone, normalizeEmail } from '@/lib/phone'
import { AuditAction, writeAudit } from '@/lib/audit'
import { getPermissions } from '@/lib/permissions'
import { toOrgDateKey, toOrgTime } from '@/lib/timezone'
import type { DistributionMode } from '@prisma/client'

// ─── Интеграции (ТЗ §14): API-ключи и приём лидов с внешних сайтов ───

export interface ApiKeyDto {
  id: string
  name: string
  keyPrefix: string
  isActive: boolean
  rateLimitPerMin: number
  lastUsedAt: string | null
  revokedAt: string | null
  createdAt: string
  createdBy: string
  createdByName: string | null
}

function apiKeyDto(key: {
  id: string
  name: string
  keyPrefix: string
  isActive: boolean
  rateLimitPerMin: number
  lastUsedAt: Date | null
  revokedAt: Date | null
  createdAt: Date
  createdBy: string
  creator?: { firstName: string; lastName: string | null; middleName: string | null } | null
}): ApiKeyDto {
  const creator = key.creator
  const createdByName = creator
    ? [creator.lastName, creator.firstName, creator.middleName].filter(Boolean).join(' ')
    : null
  return {
    id: key.id,
    name: key.name,
    keyPrefix: key.keyPrefix,
    isActive: key.isActive,
    rateLimitPerMin: key.rateLimitPerMin,
    lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
    revokedAt: key.revokedAt?.toISOString() ?? null,
    createdAt: key.createdAt.toISOString(),
    createdBy: key.createdBy,
    createdByName,
  }
}

export interface CreateApiKeyResult {
  key: ApiKeyDto
  /** Полный ключ показывается один раз при создании */
  secret: string
}

export async function createApiKey(
  actor: { organizationId: string; id: string },
  data: { name: string; rateLimitPerMin?: number },
): Promise<CreateApiKeyResult> {
  const db = org(actor.organizationId)
  const secret = 'ck_' + randomBytes(24).toString('hex')
  const created = await db.apiKey.create({
    data: {
      organizationId: actor.organizationId,
      name: data.name.trim(),
      keyPrefix: secret.slice(0, 11),
      keyHash: sha256(secret),
      rateLimitPerMin: Math.min(Math.max(data.rateLimitPerMin ?? 60, 1), 600),
      createdBy: actor.id,
    },
    include: { creator: { select: { firstName: true, lastName: true, middleName: true } } },
  })
  await writeAudit(prisma, {
    organizationId: actor.organizationId,
    actorUserId: actor.id,
    action: 'created',
    entityId: created.id,
    newValue: `API-ключ «${created.name}»`,
    field: 'api_key',
  })
  return { key: apiKeyDto(created), secret }
}

export async function listApiKeys(actor: { organizationId: string; id: string }): Promise<{ items: ApiKeyDto[] }> {
  const db = org(actor.organizationId)
  const keys = await db.apiKey.findMany({
    orderBy: { createdAt: 'desc' },
    include: { creator: { select: { firstName: true, lastName: true, middleName: true } } },
  })
  return { items: keys.map(apiKeyDto) }
}

export async function revokeApiKey(actor: { organizationId: string; id: string }, id: string): Promise<ApiKeyDto> {
  const db = org(actor.organizationId)
  const target = await db.apiKey.findFirst({ where: { id } })
  if (!target) throw new Error('NOT_FOUND')
  if (target.revokedAt) return apiKeyDto(target)
  const updated = await db.apiKey.update({
    where: { id: target.id },
    data: { revokedAt: new Date(), isActive: false },
    include: { creator: { select: { firstName: true, lastName: true, middleName: true } } },
  })
  return apiKeyDto(updated)
}

export interface IntegrationLogDto {
  id: string
  apiKeyId: string | null
  apiKeyName: string | null
  ip: string | null
  statusCode: number
  errorCode: string | null
  payloadSummary: string | null
  createdAt: string
}

export async function listIntegrationLogs(
  actor: { organizationId: string; id: string },
  page: number,
): Promise<{ items: IntegrationLogDto[]; total: number; page: number; pageSize: number; totalPages: number }> {
  const db = org(actor.organizationId)
  const pageSize = 50
  const where = {}
  const [items, total] = await Promise.all([
    db.integrationLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { apiKey: { select: { name: true } } },
    }),
    db.integrationLog.count({ where }),
  ])
  return {
    items: items.map((log) => ({
      id: log.id,
      apiKeyId: log.apiKeyId,
      apiKeyName: log.apiKey?.name ?? null,
      ip: log.ip,
      statusCode: log.statusCode,
      errorCode: log.errorCode,
      payloadSummary: log.payloadSummary,
      createdAt: log.createdAt.toISOString(),
    })),
    total,
    page,
    pageSize,
    totalPages: Math.max(Math.ceil(total / pageSize), 1),
  }
}

// ─── Правила распределения лидов (ТЗ §14) ───

export interface DistributionRuleDto {
  id: string
  sourceId: string
  sourceName: string
  mode: DistributionMode
  fixedUserId: string | null
  fixedUserName: string | null
}

export async function listDistributionRules(actor: { organizationId: string }): Promise<{ items: DistributionRuleDto[] }> {
  const db = org(actor.organizationId)
  const rules = await db.leadDistributionRule.findMany({
    orderBy: { createdAt: 'asc' },
    include: {
      source: { select: { name: true } },
      fixedUser: { select: { firstName: true, lastName: true, middleName: true } },
    },
  })
  return {
    items: rules.map((r) => ({
      id: r.id,
      sourceId: r.sourceId,
      sourceName: r.source.name,
      mode: r.mode,
      fixedUserId: r.fixedUserId,
      fixedUserName: r.fixedUser
        ? [r.fixedUser.lastName, r.fixedUser.firstName, r.fixedUser.middleName].filter(Boolean).join(' ')
        : null,
    })),
  }
}

export async function upsertDistributionRule(
  actor: { organizationId: string },
  data: { sourceId: string; mode: DistributionMode; fixedUserId?: string | null },
): Promise<DistributionRuleDto> {
  const db = org(actor.organizationId)
  const source = await db.leadSource.findFirst({ where: { id: data.sourceId } })
  if (!source) throw new Error('SOURCE_NOT_FOUND')
  if (data.mode === 'FIXED_USER') {
    if (!data.fixedUserId) throw new Error('FIXED_USER_REQUIRED')
    const user = await db.user.findFirst({ where: { id: data.fixedUserId, isActive: true } })
    if (!user) throw new Error('USER_NOT_FOUND')
  }
  const saved = await db.leadDistributionRule.upsert({
    where: { organizationId_sourceId: { organizationId: actor.organizationId, sourceId: data.sourceId } },
    create: {
      organizationId: actor.organizationId,
      sourceId: data.sourceId,
      mode: data.mode,
      fixedUserId: data.mode === 'FIXED_USER' ? data.fixedUserId : null,
    },
    update: {
      mode: data.mode,
      fixedUserId: data.mode === 'FIXED_USER' ? data.fixedUserId : null,
    },
    include: {
      source: { select: { name: true } },
      fixedUser: { select: { firstName: true, lastName: true, middleName: true } },
    },
  })
  return {
    id: saved.id,
    sourceId: saved.sourceId,
    sourceName: saved.source.name,
    mode: saved.mode,
    fixedUserId: saved.fixedUserId,
    fixedUserName: saved.fixedUser
      ? [saved.fixedUser.lastName, saved.fixedUser.firstName, saved.fixedUser.middleName].filter(Boolean).join(' ')
      : null,
  }
}

export async function deleteDistributionRule(actor: { organizationId: string }, id: string): Promise<{ ok: true }> {
  const db = org(actor.organizationId)
  const target = await db.leadDistributionRule.findFirst({ where: { id } })
  if (!target) throw new Error('NOT_FOUND')
  await db.leadDistributionRule.delete({ where: { id: target.id } })
  return { ok: true }
}

// ─── Публичный приём лидов (ТЗ §14, архитектура раздел 10) ───

export interface IntegrationLeadResult {
  leadId: string
  duplicate: boolean
  status: 'created' | 'duplicate' | 'idempotent'
  responsibleId: string | null
}

export interface ProcessLeadInput {
  apiKeyHash: string
  ip: string | null
  payload: {
    name?: string
    phone?: string
    email?: string
    company?: string
    message?: string
    source?: string
  }
  idempotencyKey: string | null
}

interface ApiKeyContext {
  id: string
  organizationId: string
  rateLimitPerMin: number
  revoked: boolean
}

async function authenticateKey(keyHash: string): Promise<ApiKeyContext | null> {
  const key = await prisma.apiKey.findUnique({ where: { keyHash } })
  if (!key) return null
  const revoked = !key.isActive || key.revokedAt !== null
  return { id: key.id, organizationId: key.organizationId, rateLimitPerMin: key.rateLimitPerMin, revoked }
}

/** Кандидаты для round-robin: активные пользователи с правом просмотра лидов. */
async function roundRobinCandidates(organizationId: string): Promise<string[]> {
  const users = await prisma.user.findMany({
    where: { organizationId, isActive: true },
    select: { id: true, isSuperAdmin: true },
  })
  const candidates: string[] = []
  for (const user of users) {
    if (user.isSuperAdmin) {
      candidates.push(user.id)
      continue
    }
    const permissions = await getPermissions(organizationId, user.id)
    const grant = permissions.grants.get('leads:view')
    if (grant?.allowed) candidates.push(user.id)
  }
  return candidates.sort()
}

/** Выбор ответственного: правило источника → режим организации (ТЗ §14). */
export async function pickResponsible(
  organizationId: string,
  sourceId: string | null,
): Promise<{ responsibleId: string | null; mode: DistributionMode }> {
  const organization = await prisma.organization.findUnique({ where: { id: organizationId } })
  if (!organization) return { responsibleId: null, mode: 'MANUAL' }

  if (sourceId) {
    const rule = await prisma.leadDistributionRule.findUnique({
      where: { organizationId_sourceId: { organizationId, sourceId } },
    })
    if (rule) {
      if (rule.mode === 'FIXED_USER') {
        const user = rule.fixedUserId
          ? await prisma.user.findFirst({ where: { id: rule.fixedUserId, isActive: true } })
          : null
        return { responsibleId: user?.id ?? null, mode: rule.mode }
      }
      if (rule.mode === 'ROUND_ROBIN') {
        const candidates = await roundRobinCandidates(organizationId)
        if (candidates.length > 0) {
          const updated = await prisma.organization.update({
            where: { id: organizationId },
            data: { roundRobinCounter: { increment: 1 } },
            select: { roundRobinCounter: true },
          })
          const index = (updated.roundRobinCounter - 1) % candidates.length
          return { responsibleId: candidates[index], mode: rule.mode }
        }
        return { responsibleId: null, mode: rule.mode }
      }
      return { responsibleId: null, mode: rule.mode }
    }
  }

  switch (organization.leadDistributionMode) {
    case 'ROUND_ROBIN': {
      const candidates = await roundRobinCandidates(organizationId)
      if (candidates.length === 0) return { responsibleId: null, mode: 'ROUND_ROBIN' }
      const updated = await prisma.organization.update({
        where: { id: organizationId },
        data: { roundRobinCounter: { increment: 1 } },
        select: { roundRobinCounter: true },
      })
      const index = (updated.roundRobinCounter - 1) % candidates.length
      return { responsibleId: candidates[index], mode: 'ROUND_ROBIN' }
    }
    case 'FIXED_USER': {
      if (!organization.defaultResponsibleId) return { responsibleId: null, mode: 'FIXED_USER' }
      const user = await prisma.user.findFirst({
        where: { id: organization.defaultResponsibleId, isActive: true },
      })
      return { responsibleId: user?.id ?? null, mode: 'FIXED_USER' }
    }
    case 'MANUAL':
    default:
      return { responsibleId: null, mode: 'MANUAL' }
  }
}

const MAX_PAYLOAD_BYTES = 16 * 1024

export function isPayloadTooLarge(rawLength: number): boolean {
  return rawLength > MAX_PAYLOAD_BYTES
}

/**
 * Обработка входящего лида — строго в порядке архитектуры раздела 10:
 * ключ → rate-limit → валидация → идемпотентность → дедупликация → создание → распределение → лог/аудит/уведомление.
 */
export async function processIntegrationLead(input: ProcessLeadInput): Promise<
  | { error: 'KEY_INVALID' }
  | { error: 'RATE_LIMITED' }
  | { error: 'VALIDATION'; details: { field: string; message: string }[] }
  | { result: IntegrationLeadResult; statusCode: number; apiKeyId: string; organizationId: string }
> {
  // 1. Bearer-ключ
  const key = await authenticateKey(input.apiKeyHash)
  if (!key) {
    // Ключ неизвестен — организации нет, логировать нечего
    return { error: 'KEY_INVALID' }
  }
  if (key.revoked) {
    await prisma.integrationLog.create({
      data: {
        organizationId: key.organizationId,
        apiKeyId: key.id,
        ip: input.ip,
        statusCode: 401,
        errorCode: 'KEY_INVALID',
        payloadSummary: 'запрос с отозванным/неактивным ключом',
      },
    })
    return { error: 'KEY_INVALID' }
  }

  // 2. Rate-limit по ключу
  if (isRateLimited(`integration:${input.apiKeyHash}`, key.rateLimitPerMin)) {
    await prisma.integrationLog.create({
      data: {
        organizationId: key.organizationId,
        apiKeyId: key.id,
        ip: input.ip,
        statusCode: 429,
        errorCode: 'RATE_LIMITED',
        payloadSummary: null,
      },
    })
    return { error: 'RATE_LIMITED' }
  }

  // 3. Валидация структуры и данных (сбор полевых ошибок)
  const details: { field: string; message: string }[] = []
  const phoneNormalized = normalizePhone(input.payload.phone)
  if (input.payload.phone?.trim() && !phoneNormalized) {
    details.push({ field: 'phone', message: 'Некорректный номер телефона' })
  }
  const emailNormalized = normalizeEmail(input.payload.email)
  if (input.payload.email?.trim() && !emailNormalized) {
    details.push({ field: 'email', message: 'Некорректный email' })
  }
  if (!phoneNormalized && !emailNormalized) {
    details.push({ field: 'phone', message: 'Укажите телефон или email' })
  }
  const clientName = (input.payload.name ?? '').trim()
  if (!clientName && !details.length) {
    details.push({ field: 'name', message: 'Укажите имя клиента' })
  }
  if (details.length > 0) {
    await prisma.integrationLog.create({
      data: {
        organizationId: key.organizationId,
        apiKeyId: key.id,
        ip: input.ip,
        statusCode: 400,
        errorCode: 'VALIDATION_ERROR',
        payloadSummary: summarize(input.payload),
      },
    })
    return { error: 'VALIDATION', details }
  }

  const db = org(key.organizationId)

  // 4. Идемпотентность
  if (input.idempotencyKey) {
    const existing = await db.integrationIdempotency.findFirst({
      where: { key: input.idempotencyKey },
      include: { lead: { select: { id: true, responsibleId: true } } },
    })
    if (existing) {
      await prisma.integrationLog.create({
        data: {
          organizationId: key.organizationId,
          apiKeyId: key.id,
          ip: input.ip,
          statusCode: 200,
          errorCode: null,
          payloadSummary: summarize(input.payload) + ' (idempotent)',
        },
      })
      return {
        result: {
          leadId: existing.lead.id,
          duplicate: false,
          status: 'idempotent',
          responsibleId: existing.lead.responsibleId,
        },
        statusCode: 200,
        apiKeyId: key.id,
        organizationId: key.organizationId,
      }
    }
  }

  // 5. Дедупликация: телефон/email у лида в открытом статусе
  if (phoneNormalized || emailNormalized) {
    const duplicate = await db.lead.findFirst({
      where: {
        deletedAt: null,
        status: { kind: 'OPEN' },
        OR: [
          ...(phoneNormalized ? [{ phoneNormalized }] : []),
          ...(emailNormalized ? [{ emailNormalized }] : []),
        ],
      },
      include: { status: { select: { kind: true } } },
      orderBy: { createdAt: 'desc' },
    })
    if (duplicate) {
      // Результат сохраняется и в идемпотентности — повтор вернёт тот же ответ без повторного создания
      if (input.idempotencyKey) {
        await db.integrationIdempotency
          .create({
            data: {
              organizationId: key.organizationId,
              key: input.idempotencyKey,
              leadId: duplicate.id,
            },
          })
          .catch(() => undefined)
      }
      await prisma.integrationLog.create({
        data: {
          organizationId: key.organizationId,
          apiKeyId: key.id,
          ip: input.ip,
          statusCode: 200,
          errorCode: null,
          payloadSummary: summarize(input.payload) + ' (duplicate)',
        },
      })
      return {
        result: { leadId: duplicate.id, duplicate: true, status: 'duplicate', responsibleId: duplicate.responsibleId },
        statusCode: 200,
        apiKeyId: key.id,
        organizationId: key.organizationId,
      }
    }
  }

  // 6-7. Создание лида: статус «Новый» (первичный), источник, receivedAt, распределение
  const initialStatus = await db.leadStatus.findFirst({
    where: { isInitial: true, kind: 'OPEN' },
    orderBy: { sortOrder: 'asc' },
  })
  if (!initialStatus) return { error: 'KEY_INVALID' } // не должно случаться; seed всегда создаёт

  const sourceName = (input.payload.source ?? '').trim()
  let sourceId: string | null = null
  if (sourceName) {
    const source = await db.leadSource.upsert({
      where: { organizationId_name: { organizationId: key.organizationId, name: sourceName } },
      create: { organizationId: key.organizationId, name: sourceName },
      update: {},
      select: { id: true },
    })
    sourceId = source.id
  }

  const distribution = await pickResponsible(key.organizationId, sourceId)
  const title = clientName || 'Заявка с сайта'

  const created = await db.lead.create({
    data: {
      organizationId: key.organizationId,
      title,
      clientName: clientName || null,
      phone: input.payload.phone?.trim() || null,
      phoneNormalized,
      email: input.payload.email?.trim() || null,
      emailNormalized,
      companyName: input.payload.company?.trim() || null,
      comment: input.payload.message?.trim() || null,
      sourceId,
      statusId: initialStatus.id,
      responsibleId: distribution.responsibleId,
      receivedAt: new Date(),
    },
    select: { id: true },
  })

  // 8. Идемпотентность-запись + лог + аудит + уведомление
  if (input.idempotencyKey) {
    await db.integrationIdempotency
      .create({
        data: {
          organizationId: key.organizationId,
          key: input.idempotencyKey,
          leadId: created.id,
        },
      })
      .catch(() => undefined)
  }

  await prisma.integrationLog.create({
    data: {
      organizationId: key.organizationId,
      apiKeyId: key.id,
      ip: input.ip,
      statusCode: 201,
      errorCode: null,
      payloadSummary: summarize(input.payload),
    },
  })

  const createdLead = await db.lead.findFirst({
    where: { id: created.id },
    include: {
      responsible: { select: { firstName: true, lastName: true, middleName: true } },
      source: { select: { name: true } },
    },
  })
  const responsibleName = createdLead?.responsible
    ? [createdLead.responsible.lastName, createdLead.responsible.firstName, createdLead.responsible.middleName]
        .filter(Boolean)
        .join(' ')
    : null

  await writeAudit(prisma, {
    organizationId: key.organizationId,
    actorUserId: null,
    action: AuditAction.API_LEAD_CREATED,
    entityType: 'LEAD',
    entityId: created.id,
    newValue: `${title}${createdLead?.source?.name ? ` (источник: ${createdLead.source.name})` : ''}`,
    field: 'api_key',
  })

  if (distribution.responsibleId) {
    const organization = await prisma.organization.findUnique({
      where: { id: key.organizationId },
      select: { timezone: true },
    })
    const timezone = organization?.timezone || 'UTC'
    await prisma.notification.create({
      data: {
        organizationId: key.organizationId,
        userId: distribution.responsibleId,
        type: 'api_lead_created',
        title: `Новый лид с сайта: ${title}`,
        body: `${clientName}${input.payload.phone ? `, ${normalizePhone(input.payload.phone)}` : ''}${
          responsibleName ? ` · назначен: ${responsibleName}` : ''
        } · ${toOrgDateKey(new Date(), timezone)} ${toOrgTime(new Date(), timezone)}`,
        entityType: 'LEAD',
        entityId: created.id,
      },
    })
  }

  // 9. Ответ
  return {
    result: {
      leadId: created.id,
      duplicate: false,
      status: 'created',
      responsibleId: distribution.responsibleId,
    },
    statusCode: 201,
    apiKeyId: key.id,
    organizationId: key.organizationId,
  }
}

function summarize(payload: ProcessLeadInput['payload']): string {
  const parts: string[] = []
  if (payload.name) parts.push(payload.name)
  if (payload.phone) parts.push(payload.phone)
  if (payload.email) parts.push(payload.email)
  if (payload.company) parts.push(payload.company)
  if (payload.source) parts.push(`источник: ${payload.source}`)
  const text = parts.join(' · ')
  return text.length > 200 ? text.slice(0, 197) + '...' : text
}
