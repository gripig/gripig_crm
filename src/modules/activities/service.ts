import type { Prisma, EntityType, ActivityStatus } from '@prisma/client'
import { prisma, org } from '@/lib/db'
import { errors } from '@/lib/errors'
import { AuditAction, writeAudit } from '@/lib/audit'
import { responsibleFilter, scopeFor, assertRecordVisible } from '@/lib/permissions'
import type { SessionContext } from '@/lib/auth'
import { fullName } from '@/lib/phone'
import { orgDayRange, dateKeysRange, toOrgDateKey, toOrgTime, shiftDateKey } from '@/lib/timezone'

type Actor = SessionContext['user']
type Scope = 'ALL' | 'DEPARTMENT' | 'OWN' | null

const responsibleSelect = { select: { id: true, firstName: true, lastName: true, middleName: true } } as const
const includeRelations = {
  type: { select: { id: true, name: true } },
  responsible: responsibleSelect,
  lead: { select: { id: true, title: true } },
  deal: { select: { id: true, title: true } },
  contact: { select: { id: true, firstName: true, lastName: true } },
  company: { select: { id: true, name: true } },
} as const

type ActivityWithRelations = Prisma.ActivityGetPayload<{ include: typeof includeRelations }>

export interface ActivityDto {
  id: string
  title: string
  typeId: string
  typeName: string
  description: string | null
  startAt: string
  endAt: string | null
  responsibleId: string
  responsibleName: string
  status: string
  reminderAt: string | null
  completedAt: string | null
  leadId: string | null
  leadTitle: string | null
  dealId: string | null
  dealTitle: string | null
  contactId: string | null
  contactName: string | null
  companyId: string | null
  companyName: string | null
  createdAt: string
  updatedAt: string
}

export function activityDto(activity: ActivityWithRelations): ActivityDto {
  return {
    id: activity.id,
    title: activity.title,
    typeId: activity.typeId,
    typeName: activity.type.name,
    description: activity.description,
    startAt: activity.startAt.toISOString(),
    endAt: activity.endAt?.toISOString() ?? null,
    responsibleId: activity.responsibleId,
    responsibleName: fullName(activity.responsible),
    status: activity.status,
    reminderAt: activity.reminderAt?.toISOString() ?? null,
    completedAt: activity.completedAt?.toISOString() ?? null,
    leadId: activity.leadId,
    leadTitle: activity.lead?.title ?? null,
    dealId: activity.dealId,
    dealTitle: activity.deal?.title ?? null,
    contactId: activity.contactId,
    contactName: activity.contact ? fullName(activity.contact) : null,
    companyId: activity.companyId,
    companyName: activity.company?.name ?? null,
    createdAt: activity.createdAt.toISOString(),
    updatedAt: activity.updatedAt.toISOString(),
  }
}

// ─── Связанная сущность: проверка существования и области видимости ───

const ENTITY_TABLE = {
  LEAD: 'lead',
  DEAL: 'deal',
  CONTACT: 'contact',
  COMPANY: 'company',
} as const

export interface EntityLink {
  entityType?: EntityType
  entityId?: string
}

async function validateEntityLink(actor: Actor, scope: Scope, link: EntityLink) {
  if (!link.entityType || !link.entityId) return
  const db = org(actor.organizationId)
  const record = await (async () => {
    switch (link.entityType) {
      case 'LEAD':
        return db.lead.findFirst({ where: { id: link.entityId, deletedAt: null } })
      case 'DEAL':
        return db.deal.findFirst({ where: { id: link.entityId, deletedAt: null } })
      case 'CONTACT':
        return db.contact.findFirst({ where: { id: link.entityId, deletedAt: null, mergedIntoId: null } })
      case 'COMPANY':
        return db.company.findFirst({ where: { id: link.entityId, deletedAt: null } })
    }
  })()
  if (!record) throw errors.badRequest('Связанная запись не найдена')
  // Видимость связанной записи обязательна (дело не может ссылаться на скрытое)
  await assertRecordVisible(actor, scope, record)
}

// ─── Список ───

export interface ListActivitiesOptions {
  page: number
  pageSize: number
  q?: string
  status?: ActivityStatus | 'OVERDUE'
  responsibleId?: string
  typeId?: string
  leadId?: string
  dealId?: string
  contactId?: string
  companyId?: string
}

export async function listActivities(actor: Actor, options: ListActivitiesOptions): Promise<{ items: ActivityDto[]; total: number }> {
  const db = org(actor.organizationId)
  const scope = await scopeFor(actor, 'calendar')
  const responsibleIds = await responsibleFilter(actor, scope)

  const now = new Date()
  const where: Prisma.ActivityWhereInput = {
    ...(responsibleIds !== undefined
      ? { responsibleId: typeof responsibleIds === 'string' ? responsibleIds : { in: responsibleIds } }
      : {}),
    ...(options.responsibleId ? { responsibleId: options.responsibleId } : {}),
    ...(options.typeId ? { typeId: options.typeId } : {}),
    ...(options.leadId ? { leadId: options.leadId } : {}),
    ...(options.dealId ? { dealId: options.dealId } : {}),
    ...(options.contactId ? { contactId: options.contactId } : {}),
    ...(options.companyId ? { companyId: options.companyId } : {}),
    ...(options.status === 'OVERDUE'
      ? { status: 'PLANNED', startAt: { lt: now } }
      : options.status
        ? { status: options.status }
        : {}),
    ...(options.q
      ? {
          OR: [
            { title: { contains: options.q, mode: 'insensitive' } },
            { description: { contains: options.q, mode: 'insensitive' } },
          ],
        }
      : {}),
  }
  const orderBy: Prisma.ActivityOrderByWithRelationInput = { startAt: 'asc' }

  const [rows, total] = await Promise.all([
    db.activity.findMany({
      where,
      include: includeRelations,
      orderBy,
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    }),
    db.activity.count({ where }),
  ])
  return { items: rows.map(activityDto), total }
}

// ─── Создание / редактирование ───

export interface ActivityData {
  title: string
  typeId: string
  description?: string | null
  startAt: string
  endAt?: string | null
  responsibleId?: string
  reminderAt?: string | null
  leadId?: string | null
  dealId?: string | null
  contactId?: string | null
  companyId?: string | null
}

function parseDate(date?: string | null): Date | null {
  if (!date?.trim()) return null
  const parsed = new Date(date)
  if (Number.isNaN(parsed.getTime())) throw errors.badRequest('Некорректная дата')
  return parsed
}

export async function createActivity(actor: Actor, data: ActivityData): Promise<ActivityDto> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const scope = await scopeFor(actor, 'activities')

  const responsibleId = data.responsibleId ?? actor.id
  const responsible = await db.user.findFirst({ where: { id: responsibleId, isActive: true } })
  if (!responsible) throw errors.badRequest('Указанный ответственный не найден или заблокирован')

  const type = await db.activityType.findFirst({ where: { id: data.typeId } })
  if (!type) throw errors.badRequest('Указанный тип дела не найден')

  const startAt = parseDate(data.startAt)
  if (!startAt) throw errors.badRequest('Укажите дату и время начала')
  const endAt = parseDate(data.endAt)
  if (endAt && endAt < startAt) throw errors.badRequest('Время окончания раньше времени начала')
  const reminderAt = parseDate(data.reminderAt)

  await validateEntityLink(actor, scope, { entityType: 'LEAD', entityId: data.leadId ?? undefined })
  await validateEntityLink(actor, scope, { entityType: 'DEAL', entityId: data.dealId ?? undefined })
  await validateEntityLink(actor, scope, { entityType: 'CONTACT', entityId: data.contactId ?? undefined })
  await validateEntityLink(actor, scope, { entityType: 'COMPANY', entityId: data.companyId ?? undefined })

  const activity = await prisma.activity.create({
    data: {
      organizationId,
      title: data.title,
      typeId: data.typeId,
      description: data.description?.trim() || null,
      startAt,
      endAt,
      responsibleId,
      reminderAt,
      leadId: data.leadId ?? null,
      dealId: data.dealId ?? null,
      contactId: data.contactId ?? null,
      companyId: data.companyId ?? null,
    },
    include: includeRelations,
  })

  await prisma.$transaction(async (tx) => {
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.ACTIVITY_CREATED,
      entityType: null,
      entityId: activity.id,
      newValue: activity.title,
    })
  })

  return activityDto(activity)
}

export interface ActivityUpdateData {
  title?: string
  typeId?: string
  description?: string | null
  startAt?: string
  endAt?: string | null
  responsibleId?: string
  reminderAt?: string | null
  leadId?: string | null
  dealId?: string | null
  contactId?: string | null
  companyId?: string | null
}

export async function loadActivity(actor: Actor, id: string): Promise<ActivityWithRelations> {
  const db = org(actor.organizationId)
  const activity = await db.activity.findFirst({ where: { id }, include: includeRelations })
  if (!activity) throw errors.notFound('Дело не найдено')
  return activity
}

export async function updateActivity(actor: Actor, scope: Scope, id: string, data: ActivityUpdateData): Promise<ActivityDto> {
  const organizationId = actor.organizationId
  const target = await loadActivity(actor, id)
  await assertRecordVisible(actor, scope, target)

  const db = org(organizationId)
  if (data.typeId) {
    const type = await db.activityType.findFirst({ where: { id: data.typeId } })
    if (!type) throw errors.badRequest('Указанный тип дела не найден')
  }
  if (data.responsibleId && data.responsibleId !== target.responsibleId) {
    const responsible = await db.user.findFirst({ where: { id: data.responsibleId, isActive: true } })
    if (!responsible) throw errors.badRequest('Указанный ответственный не найден или заблокирован')
  }

  await validateEntityLink(actor, scope, { entityType: 'LEAD', entityId: data.leadId ?? undefined })
  await validateEntityLink(actor, scope, { entityType: 'DEAL', entityId: data.dealId ?? undefined })
  await validateEntityLink(actor, scope, { entityType: 'CONTACT', entityId: data.contactId ?? undefined })
  await validateEntityLink(actor, scope, { entityType: 'COMPANY', entityId: data.companyId ?? undefined })

  const startAt = data.startAt !== undefined ? parseDate(data.startAt) : target.startAt
  const endAt = data.endAt !== undefined ? parseDate(data.endAt) : target.endAt
  if (startAt && endAt && endAt < startAt) throw errors.badRequest('Время окончания раньше времени начала')

  const after = {
    title: data.title ?? target.title,
    typeId: data.typeId ?? target.typeId,
    description: data.description !== undefined ? data.description?.trim() || null : target.description,
    startAt: startAt ?? target.startAt,
    endAt,
    responsibleId: data.responsibleId ?? target.responsibleId,
    reminderAt: data.reminderAt !== undefined ? parseDate(data.reminderAt) : target.reminderAt,
    leadId: data.leadId !== undefined ? data.leadId : target.leadId,
    dealId: data.dealId !== undefined ? data.dealId : target.dealId,
    contactId: data.contactId !== undefined ? data.contactId : target.contactId,
    companyId: data.companyId !== undefined ? data.companyId : target.companyId,
    // Напоминание должно сработать заново после изменения времени или напоминания
    reminderSent:
      (data.startAt !== undefined || data.reminderAt !== undefined) && target.status === 'PLANNED'
        ? false
        : target.reminderSent,
  }

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.activity.update({
      where: { id: target.id, organizationId },
      data: after,
      include: includeRelations,
    })
    const moved = after.startAt.getTime() !== target.startAt.getTime()
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: moved ? AuditAction.UPDATED : AuditAction.ACTIVITY_UPDATED,
      entityType: null,
      entityId: target.id,
      field: moved ? 'перенос' : undefined,
      oldValue: moved ? target.startAt.toISOString() : undefined,
      newValue: moved ? after.startAt.toISOString() : undefined,
    })
    return result
  })
  return activityDto(updated)
}

// ─── Завершение / отмена / перенос (ТЗ §11) ───

export async function completeActivity(actor: Actor, scope: Scope, id: string): Promise<ActivityDto> {
  const organizationId = actor.organizationId
  const target = await loadActivity(actor, id)
  await assertRecordVisible(actor, scope, target)
  if (target.status === 'DONE') throw errors.conflict('Дело уже выполнено')
  if (target.status === 'CANCELED') throw errors.badRequest('Отменённое дело нельзя завершить')

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.activity.update({
      where: { id: target.id, organizationId },
      data: { status: 'DONE', completedAt: new Date() },
      include: includeRelations,
    })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.ACTIVITY_COMPLETED,
      entityType: null,
      entityId: target.id,
      newValue: target.title,
    })
    return result
  })
  return activityDto(updated)
}

export async function cancelActivity(actor: Actor, scope: Scope, id: string): Promise<ActivityDto> {
  const organizationId = actor.organizationId
  const target = await loadActivity(actor, id)
  await assertRecordVisible(actor, scope, target)
  if (target.status === 'CANCELED') throw errors.conflict('Дело уже отменено')
  if (target.status === 'DONE') throw errors.badRequest('Выполненное дело нельзя отменить')

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.activity.update({
      where: { id: target.id, organizationId },
      data: { status: 'CANCELED' },
      include: includeRelations,
    })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.ACTIVITY_CANCELED,
      entityType: null,
      entityId: target.id,
      newValue: target.title,
    })
    return result
  })
  return activityDto(updated)
}

export interface RescheduleData {
  startAt: string
  endAt?: string | null
  reminderAt?: string | null
}

export async function rescheduleActivity(actor: Actor, scope: Scope, id: string, data: RescheduleData): Promise<ActivityDto> {
  const organizationId = actor.organizationId
  const target = await loadActivity(actor, id)
  await assertRecordVisible(actor, scope, target)
  if (target.status === 'DONE') throw errors.badRequest('Выполненное дело нельзя переносить')

  const startAt = parseDate(data.startAt)
  if (!startAt) throw errors.badRequest('Укажите новую дату и время')
  const endAt = data.endAt !== undefined ? parseDate(data.endAt) : target.endAt
  if (endAt && endAt < startAt) throw errors.badRequest('Время окончания раньше времени начала')

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.activity.update({
      where: { id: target.id, organizationId },
      data: { startAt, endAt, ...(data.reminderAt !== undefined ? { reminderAt: parseDate(data.reminderAt) } : {}), reminderSent: false },
      include: includeRelations,
    })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.UPDATED,
      entityType: null,
      entityId: target.id,
      field: 'перенос',
      oldValue: target.startAt.toISOString(),
      newValue: startAt.toISOString(),
    })
    return result
  })
  return activityDto(updated)
}

export async function deleteActivity(actor: Actor, scope: Scope, id: string): Promise<void> {
  const organizationId = actor.organizationId
  const target = await loadActivity(actor, id)
  await assertRecordVisible(actor, scope, target)

  await prisma.$transaction(async (tx) => {
    await tx.activity.delete({ where: { id: target.id, organizationId } })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.ACTIVITY_DELETED,
      entityType: null,
      entityId: target.id,
      oldValue: target.title,
    })
  })
}

// ─── Календарь (ТЗ §12: день/неделя/месяц/список, часовой пояс организации) ───

export interface CalendarOptions {
  view: 'day' | 'week' | 'month' | 'list'
  date: string // YYYY-MM-DD в часовом поясе организации
  responsibleId?: string
  typeId?: string
  includeCompleted?: boolean
}

export async function getCalendar(actor: Actor, options: CalendarOptions) {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const scope = await scopeFor(actor, 'calendar')
  const responsibleIds = await responsibleFilter(actor, scope)

  const organization = await db.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } })
  const timezone = organization?.timezone || 'UTC'

  let days: string[]
  if (options.view === 'day') {
    days = [options.date]
  } else if (options.view === 'week') {
    // Неделя начинается с понедельника
    const base = new Date(`${options.date}T00:00:00Z`)
    const weekday = (base.getUTCDay() + 6) % 7 // 0 = понедельник
    const monday = new Date(base.getTime() - weekday * 86400000)
    days = dateKeysRange(monday.toISOString().slice(0, 10), 7)
  } else if (options.view === 'month') {
    // Все дни месяца + хвосты соседних недель, чтобы неделя была полной
    const [y, m] = options.date.split('-').map(Number)
    const first = new Date(Date.UTC(y, m - 1, 1))
    const last = new Date(Date.UTC(y, m, 0))
    const firstWeekday = (first.getUTCDay() + 6) % 7
    const start = new Date(first.getTime() - firstWeekday * 86400000)
    const totalDays = Math.ceil((last.getTime() - start.getTime()) / 86400000) + ((last.getUTCDay() + 6) % 7 === 6 ? 0 : 6 - ((last.getUTCDay() + 6) % 7)) + 1
    days = dateKeysRange(start.toISOString().slice(0, 10), Math.max(totalDays, 28))
  } else {
    days = [options.date]
  }

  const rangeStart = orgDayRange(days[0], timezone).from
  const rangeEnd = orgDayRange(days[days.length - 1], timezone).to

  const where: Prisma.ActivityWhereInput = {
    startAt: { gte: rangeStart, lt: rangeEnd },
    ...(responsibleIds !== undefined
      ? { responsibleId: typeof responsibleIds === 'string' ? responsibleIds : { in: responsibleIds } }
      : {}),
    ...(options.responsibleId ? { responsibleId: options.responsibleId } : {}),
    ...(options.typeId ? { typeId: options.typeId } : {}),
    ...(!options.includeCompleted ? { status: { in: ['PLANNED', 'IN_PROGRESS'] } } : {}),
  }

  const activities = await db.activity.findMany({
    where,
    include: includeRelations,
    orderBy: { startAt: 'asc' },
    take: 1000,
  })

  const now = new Date()
  const items = activities.map((activity) => ({
    ...activityDto(activity),
    isOverdue: activity.status === 'PLANNED' && activity.startAt < now,
    orgDate: toOrgDateKey(activity.startAt, timezone),
    orgTime: toOrgTime(activity.startAt, timezone),
  }))

  return {
    timezone,
    view: options.view,
    date: options.date,
    days: days.map((key) => ({ date: key })),
    items,
  }
}

// ─── Календарный Kanban (ТЗ §12.1): столбцы — дни ───

export interface CalendarKanbanOptions {
  start?: string
  days?: number
  responsibleId?: string
  typeId?: string
}

export async function getCalendarKanban(actor: Actor, options: CalendarKanbanOptions) {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const scope = await scopeFor(actor, 'calendar')
  const responsibleIds = await responsibleFilter(actor, scope)

  const organization = await db.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } })
  const timezone = organization?.timezone || 'UTC'
  const today = toOrgDateKey(new Date(), timezone)
  const startKey = options.start || today
  const dayCount = Math.min(Math.max(options.days ?? 7, 1), 14)
  const days = dateKeysRange(startKey, dayCount)

  const rangeStart = orgDayRange(days[0], timezone).from
  const rangeEnd = orgDayRange(days[days.length - 1], timezone).to

  const where: Prisma.ActivityWhereInput = {
    startAt: { gte: rangeStart, lt: rangeEnd },
    status: { in: ['PLANNED', 'IN_PROGRESS'] },
    ...(responsibleIds !== undefined
      ? { responsibleId: typeof responsibleIds === 'string' ? responsibleIds : { in: responsibleIds } }
      : {}),
    ...(options.responsibleId ? { responsibleId: options.responsibleId } : {}),
    ...(options.typeId ? { typeId: options.typeId } : {}),
  }

  const activities = await db.activity.findMany({
    where,
    include: includeRelations,
    orderBy: { startAt: 'asc' },
    take: 1000,
  })

  const now = new Date()
  const columns = days.map((key) => {
    const { from, to } = orgDayRange(key, timezone)
    const dayActivities = activities
      .filter((a) => a.startAt >= from && a.startAt < to)
      .sort((a, b) => a.startAt.getTime() - b.startAt.getTime())
      .map((a) => ({
        ...activityDto(a),
        isOverdue: a.status === 'PLANNED' && a.startAt < now,
        orgTime: toOrgTime(a.startAt, timezone),
      }))
    return {
      date: key,
      isToday: key === today,
      activities: dayActivities,
    }
  })

  return { timezone, today, columns }
}
