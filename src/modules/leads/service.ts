import { EntityType } from '@prisma/client'
import type { Prisma } from '@prisma/client'
import { prisma, org } from '@/lib/db'
import { errors } from '@/lib/errors'
import { AuditAction, writeAudit, diffFields, responsibleNameMap, type Tx } from '@/lib/audit'
import { responsibleFilter, scopeFor, assertRecordVisible } from '@/lib/permissions'
import type { SessionContext } from '@/lib/auth'
import { fullName, normalizeEmail, normalizePhone } from '@/lib/phone'
import { normalizeCompanyName } from '@/modules/companies/service'
import { initialLeadStatus } from '@/modules/settings/lead-statuses'

type Actor = SessionContext['user']
type Scope = 'ALL' | 'DEPARTMENT' | 'OWN' | null

const responsibleSelect = { select: { id: true, firstName: true, lastName: true, middleName: true } } as const
const statusSelect = { select: { id: true, name: true, color: true, kind: true, sortOrder: true } } as const

type LeadWithRelations = Prisma.LeadGetPayload<{
  include: {
    status: typeof statusSelect
    source: { select: { id: true; name: true } }
    responsible: typeof responsibleSelect
    contact: { select: { id: true; firstName: true; lastName: true } }
    company: { select: { id: true; name: true; deletedAt: true } }
  }
}>

export interface LeadDto {
  id: string
  title: string
  clientName: string | null
  phone: string | null
  phoneNormalized: string | null
  email: string | null
  companyName: string | null
  companyId: string | null
  contactId: string | null
  comment: string | null
  sourceId: string | null
  sourceName: string | null
  statusId: string
  statusName: string
  statusColor: string
  statusKind: string
  responsibleId: string | null
  responsibleName: string | null
  convertedAt: string | null
  deletedAt: string | null
  createdAt: string
  updatedAt: string
}

export function leadDto(lead: LeadWithRelations): LeadDto {
  return {
    id: lead.id,
    title: lead.title,
    clientName: lead.clientName,
    phone: lead.phone,
    phoneNormalized: lead.phoneNormalized,
    email: lead.email,
    companyName: lead.companyName,
    companyId: lead.companyId,
    contactId: lead.contactId,
    comment: lead.comment,
    sourceId: lead.sourceId,
    sourceName: lead.source?.name ?? null,
    statusId: lead.statusId,
    statusName: lead.status.name,
    statusColor: lead.status.color,
    statusKind: lead.status.kind,
    responsibleId: lead.responsibleId,
    responsibleName: lead.responsible ? fullName(lead.responsible) : null,
    convertedAt: lead.convertedAt?.toISOString() ?? null,
    deletedAt: lead.deletedAt?.toISOString() ?? null,
    createdAt: lead.createdAt.toISOString(),
    updatedAt: lead.updatedAt.toISOString(),
  }
}

export async function loadLead(actor: Actor, id: string): Promise<LeadWithRelations> {
  const db = org(actor.organizationId)
  const lead = await db.lead.findFirst({
    where: { id },
    include: {
      status: statusSelect,
      source: { select: { id: true, name: true } },
      responsible: responsibleSelect,
      contact: { select: { id: true, firstName: true, lastName: true } },
      company: { select: { id: true, name: true, deletedAt: true } },
    },
  })
  if (!lead) throw errors.notFound('Лид не найден')
  return lead
}

// ─── Список ───

export interface ListLeadsOptions {
  page: number
  pageSize: number
  q?: string
  statusId?: string
  responsibleId?: string
  sourceId?: string
  deleted?: boolean
  sort?: 'createdAt' | 'updatedAt' | 'title'
  dir?: 'asc' | 'desc'
}

export async function listLeads(actor: Actor, options: ListLeadsOptions): Promise<{ items: LeadDto[]; total: number }> {
  const db = org(actor.organizationId)
  const scope = await scopeFor(actor, 'leads')
  const responsibleIds = await responsibleFilter(actor, scope)

  const where: Prisma.LeadWhereInput = {
    deletedAt: options.deleted ? { not: null } : null,
    ...(responsibleIds !== undefined
      ? { responsibleId: typeof responsibleIds === 'string' ? responsibleIds : { in: responsibleIds } }
      : {}),
    ...(options.responsibleId ? { responsibleId: options.responsibleId } : {}),
    ...(options.statusId ? { statusId: options.statusId } : {}),
    ...(options.sourceId ? { sourceId: options.sourceId } : {}),
    ...(options.q
      ? {
          OR: [
            { title: { contains: options.q, mode: 'insensitive' } },
            { clientName: { contains: options.q, mode: 'insensitive' } },
            { phone: { contains: options.q } },
            { email: { contains: options.q, mode: 'insensitive' } },
            { companyName: { contains: options.q, mode: 'insensitive' } },
            { comment: { contains: options.q, mode: 'insensitive' } },
          ],
        }
      : {}),
  }
  const orderBy: Prisma.LeadOrderByWithRelationInput = { [options.sort ?? 'createdAt']: options.dir ?? 'desc' }

  const [rows, total] = await Promise.all([
    db.lead.findMany({
      where,
      include: { status: statusSelect, source: { select: { id: true, name: true } }, responsible: responsibleSelect, contact: { select: { id: true, firstName: true, lastName: true } }, company: { select: { id: true, name: true, deletedAt: true } } },
      orderBy,
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    }),
    db.lead.count({ where }),
  ])
  return { items: rows.map(leadDto), total }
}

// ─── Kanban (ТЗ §8.2) ───

export interface KanbanOptions {
  search?: string
  responsibleId?: string
  sourceId?: string
  perColumn?: number
}

export async function getKanbanBoard(actor: Actor, options: KanbanOptions) {
  const db = org(actor.organizationId)
  const scope = await scopeFor(actor, 'leads')
  const responsibleIds = await responsibleFilter(actor, scope)
  const perColumn = Math.min(Math.max(options.perColumn ?? 30, 5), 100)

  const scopeWhere: Prisma.LeadWhereInput = {
    ...(responsibleIds !== undefined
      ? { responsibleId: typeof responsibleIds === 'string' ? responsibleIds : { in: responsibleIds } }
      : {}),
    ...(options.responsibleId ? { responsibleId: options.responsibleId } : {}),
    ...(options.sourceId ? { sourceId: options.sourceId } : {}),
    ...(options.search
      ? {
          OR: [
            { title: { contains: options.search, mode: 'insensitive' } },
            { clientName: { contains: options.search, mode: 'insensitive' } },
            { phone: { contains: options.search } },
            { email: { contains: options.search, mode: 'insensitive' } },
            { companyName: { contains: options.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  }

  // Статусы доски: порядок настроен суперадминистратором (ТЗ §8.2)
  const statuses = await db.leadStatus.findMany({ orderBy: { sortOrder: 'asc' } })

  const columns = await Promise.all(
    statuses.map(async (status) => {
      const where: Prisma.LeadWhereInput = { AND: [{ deletedAt: null }, scopeWhere] }
      const [total, cards] = await Promise.all([
        db.lead.count({ where: { AND: [where, { statusId: status.id }] } }),
        db.lead.findMany({
          where: { AND: [where, { statusId: status.id }] },
          include: { status: statusSelect, source: { select: { id: true, name: true } }, responsible: responsibleSelect, contact: { select: { id: true, firstName: true, lastName: true } }, company: { select: { id: true, name: true, deletedAt: true } } },
          orderBy: { createdAt: 'desc' },
          take: perColumn,
        }),
      ])
      return {
        id: status.id,
        name: status.name,
        color: status.color,
        kind: status.kind,
        sortOrder: status.sortOrder,
        total,
        cards: cards.map((lead) => ({
          ...leadDto(lead),
          // Ближайшее запланированное дело (ТЗ §8.2 «Ближайшее дело»)
          nextActivity: null as null | { id: string; title: string; startAt: string },
        })),
      }
    }),
  )

  // Ближайшие дела по отображённым лидам (данные появятся с этапа 6 — модель готова)
  const leadIds = columns.flatMap((c) => c.cards.map((card) => card.id))
  if (leadIds.length) {
    const activities = await db.activity.findMany({
      where: { leadId: { in: leadIds }, status: 'PLANNED', startAt: { gte: new Date() } },
      orderBy: { startAt: 'asc' },
      select: { id: true, leadId: true, title: true, startAt: true },
    })
    const nearest = new Map<string, { id: string; title: string; startAt: string }>()
    for (const activity of activities) {
      if (activity.leadId && !nearest.has(activity.leadId)) {
        nearest.set(activity.leadId, { id: activity.id, title: activity.title, startAt: activity.startAt.toISOString() })
      }
    }
    for (const column of columns) {
      for (const card of column.cards) {
        card.nextActivity = nearest.get(card.id) ?? null
      }
    }
  }

  return { columns }
}

// ─── Создание ───

export interface LeadData {
  title: string
  clientName?: string | null
  phone?: string | null
  email?: string | null
  companyName?: string | null
  comment?: string | null
  sourceId?: string | null
  statusId?: string
  responsibleId?: string
}

export async function createLead(actor: Actor, data: LeadData): Promise<LeadDto> {
  const organizationId = actor.organizationId
  const db = org(organizationId)

  const responsibleId = data.responsibleId ?? actor.id
  const responsible = await db.user.findFirst({ where: { id: responsibleId, isActive: true } })
  if (!responsible) throw errors.badRequest('Указанный ответственный не найден или заблокирован')

  if (data.sourceId) {
    const source = await db.leadSource.findFirst({ where: { id: data.sourceId } })
    if (!source) throw errors.badRequest('Указанный источник не найден')
  }

  const phoneNormalized = data.phone?.trim() ? normalizePhone(data.phone) : null
  if (data.phone?.trim() && !phoneNormalized) throw errors.badRequest('Некорректный телефон. Пример: +7 912 345-67-89')
  const emailNormalized = data.email?.trim() ? normalizeEmail(data.email) : null
  if (data.email?.trim() && !emailNormalized) throw errors.badRequest('Некорректный email')

  // Защита от дублей лидов по телефону (ТЗ §8.4); повторные заявки приходят через интеграцию
  if (phoneNormalized) {
    const existing = await db.lead.findFirst({ where: { phoneNormalized, deletedAt: null } })
    if (existing) throw errors.conflict(`Лид с таким телефоном уже существует: «${existing.title}». Повторные заявки обрабатывайте в существующем лиде`)
  }

  // Статус: указанный или первичный; новые лиды попадают только в открытый статус
  const status = data.statusId
    ? await db.leadStatus.findFirst({ where: { id: data.statusId } })
    : await initialLeadStatus(organizationId)
  if (!status) throw errors.badRequest('Указанный статус не найден')
  if (status.kind !== 'OPEN') throw errors.badRequest('Новый лид нельзя поместить в закрытый статус')

  const lead = await prisma.lead.create({
    data: {
      organizationId,
      title: data.title,
      clientName: data.clientName?.trim() || null,
      phone: data.phone?.trim() || null,
      phoneNormalized,
      email: data.email?.trim() || null,
      emailNormalized,
      companyName: data.companyName?.trim() || null,
      comment: data.comment?.trim() || null,
      sourceId: data.sourceId ?? null,
      statusId: status.id,
      responsibleId,
    },
    include: { status: statusSelect, source: { select: { id: true, name: true } }, responsible: responsibleSelect, contact: { select: { id: true, firstName: true, lastName: true } }, company: { select: { id: true, name: true, deletedAt: true } } },
  })

  await prisma.$transaction(async (tx) => {
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.CREATED,
      entityType: EntityType.LEAD,
      entityId: lead.id,
      newValue: lead.title,
    })
  })

  return leadDto(lead)
}

// ─── Редактирование ───

export interface LeadUpdateData {
  title?: string
  clientName?: string | null
  phone?: string | null
  email?: string | null
  companyName?: string | null
  comment?: string | null
  sourceId?: string | null
  statusId?: string
  responsibleId?: string
}

export async function updateLead(actor: Actor, scope: Scope, id: string, data: LeadUpdateData): Promise<LeadDto> {
  const organizationId = actor.organizationId
  const target = await loadLead(actor, id)
  if (target.deletedAt) throw errors.notFound('Лид не найден (перемещён в корзину)')
  await assertRecordVisible(actor, scope, target)

  if (data.responsibleId && data.responsibleId !== target.responsibleId) {
    const db = org(organizationId)
    const responsible = await db.user.findFirst({ where: { id: data.responsibleId, isActive: true } })
    if (!responsible) throw errors.badRequest('Указанный ответственный не найден или заблокирован')
  }
  if (data.sourceId) {
    const db = org(organizationId)
    const source = await db.leadSource.findFirst({ where: { id: data.sourceId } })
    if (!source) throw errors.badRequest('Указанный источник не найден')
  }

  const phoneRaw = data.phone !== undefined ? data.phone : target.phone
  const emailRaw = data.email !== undefined ? data.email : target.email
  const phoneNormalized = phoneRaw?.trim() ? normalizePhone(phoneRaw) : null
  if (phoneRaw?.trim() && !phoneNormalized) throw errors.badRequest('Некорректный телефон')
  const emailNormalized = emailRaw?.trim() ? normalizeEmail(emailRaw) : null
  if (emailRaw?.trim() && !emailNormalized) throw errors.badRequest('Некорректный email')

  // Правила смены статуса (ТЗ §8.4: конвертированный лид — финален)
  let newStatusId = target.statusId
  if (data.statusId && data.statusId !== target.statusId) {
    const db = org(organizationId)
    const status = await db.leadStatus.findFirst({ where: { id: data.statusId } })
    if (!status) throw errors.badRequest('Указанный статус не найден')
    if (target.status.kind === 'CONVERTED') {
      throw errors.badRequest('Конвертированный лид имеет финальный статус и не может быть изменён')
    }
    if (status.kind === 'CONVERTED') {
      throw errors.badRequest('Перевести лид в статус «Конвертирован» можно только конвертацией в сделку')
    }
    newStatusId = status.id
  }

  const after = {
    title: data.title ?? target.title,
    clientName: data.clientName !== undefined ? data.clientName?.trim() || null : target.clientName,
    phone: phoneRaw?.trim() || null,
    phoneNormalized,
    email: emailRaw?.trim() || null,
    emailNormalized,
    companyName: data.companyName !== undefined ? data.companyName?.trim() || null : target.companyName,
    comment: data.comment !== undefined ? data.comment?.trim() || null : target.comment,
    sourceId: data.sourceId !== undefined ? data.sourceId : target.sourceId,
    statusId: newStatusId,
    responsibleId: data.responsibleId ?? target.responsibleId,
  }

  const updated = await prisma.$transaction(async (tx) => {
    const names = await responsibleNameMap(organizationId, [target.responsibleId, after.responsibleId])
    const changes = diffFields(target as unknown as Record<string, unknown>, after as unknown as Record<string, unknown>, {
      responsibleId: (value) => (value == null ? null : names.get(String(value)) ?? null),
    })
    for (const change of changes) {
      if (change.field === 'phoneNormalized' || change.field === 'emailNormalized') continue
      const isStatusChange = change.field === 'statusId'
      await writeAudit(tx, {
        organizationId,
        actorUserId: actor.id,
        action: isStatusChange ? AuditAction.STATUS_CHANGED : AuditAction.UPDATED,
        entityType: EntityType.LEAD,
        entityId: target.id,
        field: change.field,
        oldValue: change.oldValue,
        newValue: change.newValue,
      })
    }
    if (after.responsibleId !== target.responsibleId && after.responsibleId) {
      const newResponsible = await tx.user.findFirst({
        where: { id: after.responsibleId },
        select: { firstName: true, lastName: true, middleName: true },
      })
      await writeAudit(tx, {
        organizationId,
        actorUserId: actor.id,
        action: AuditAction.RESPONSIBLE_CHANGED,
        entityType: EntityType.LEAD,
        entityId: target.id,
        oldValue: target.responsible ? fullName(target.responsible) : null,
        newValue: newResponsible ? fullName(newResponsible) : null,
      })
    }
    return tx.lead.update({
      where: { id: target.id, organizationId },
      data: after,
      include: { status: statusSelect, source: { select: { id: true, name: true } }, responsible: responsibleSelect, contact: { select: { id: true, firstName: true, lastName: true } }, company: { select: { id: true, name: true, deletedAt: true } } },
    })
  })

  return leadDto(updated)
}

// ─── Мягкое удаление / восстановление ───

export async function deleteLead(actor: Actor, scope: Scope, id: string): Promise<void> {
  const organizationId = actor.organizationId
  const target = await loadLead(actor, id)
  if (target.deletedAt) throw errors.notFound('Лид уже в корзине')
  await assertRecordVisible(actor, scope, target)

  await prisma.$transaction(async (tx) => {
    await tx.lead.update({
      where: { id: target.id, organizationId },
      data: { deletedAt: new Date(), phoneNormalized: null, emailNormalized: null },
    })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.DELETED,
      entityType: EntityType.LEAD,
      entityId: target.id,
      oldValue: target.title,
    })
  })
}

export async function restoreLead(actor: Actor, scope: Scope, id: string): Promise<LeadDto> {
  const organizationId = actor.organizationId
  const target = await loadLead(actor, id)
  if (!target.deletedAt) throw errors.notFound('Удалённый лид не найден')
  await assertRecordVisible(actor, scope, target)

  const phoneNormalized = normalizePhone(target.phone)
  if (phoneNormalized) {
    const db = org(organizationId)
    const conflicting = await db.lead.findFirst({ where: { phoneNormalized, deletedAt: null, id: { not: id } } })
    if (conflicting) throw errors.conflict(`Телефон ${target.phone} уже занят лидом «${conflicting.title}»`)
  }

  const restored = await prisma.$transaction(async (tx) => {
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.RESTORED,
      entityType: EntityType.LEAD,
      entityId: target.id,
      newValue: target.title,
    })
    return tx.lead.update({
      where: { id: target.id, organizationId },
      data: { deletedAt: null, phoneNormalized, emailNormalized: normalizeEmail(target.email) },
      include: { status: statusSelect, source: { select: { id: true, name: true } }, responsible: responsibleSelect, contact: { select: { id: true, firstName: true, lastName: true } }, company: { select: { id: true, name: true, deletedAt: true } } },
    })
  })
  return leadDto(restored)
}

// ─── Массовые операции (ТЗ §8.2) ───

export interface BulkLeadsData {
  ids: string[]
  responsibleId?: string
  statusId?: string
}

export async function bulkUpdateLeads(actor: Actor, scope: Scope, data: BulkLeadsData): Promise<{ updated: number; skipped: number }> {
  const organizationId = actor.organizationId
  if (!data.ids.length) throw errors.badRequest('Не выбрано ни одного лида')
  if (data.ids.length > 100) throw errors.badRequest('За один раз можно изменить не более 100 лидов')
  if (!data.responsibleId && !data.statusId) throw errors.badRequest('Укажите нового ответственного или статус')

  const db = org(organizationId)
  const leads = await db.lead.findMany({ where: { id: { in: data.ids }, deletedAt: null } })
  if (leads.length !== data.ids.length) throw errors.badRequest('Часть выбранных лидов не найдена или удалена')
  for (const lead of leads) {
    await assertRecordVisible(actor, scope, lead)
  }

  let newResponsibleId: string | undefined
  if (data.responsibleId) {
    const responsible = await db.user.findFirst({ where: { id: data.responsibleId, isActive: true } })
    if (!responsible) throw errors.badRequest('Указанный ответственный не найден или заблокирован')
    newResponsibleId = data.responsibleId
  }

  let newStatus: { id: string; name: string } | undefined
  if (data.statusId) {
    const status = await db.leadStatus.findFirst({ where: { id: data.statusId } })
    if (!status) throw errors.badRequest('Указанный статус не найден')
    if (status.kind === 'CONVERTED') throw errors.badRequest('Статус «Конвертирован» устанавливается только конвертацией')
    if (leads.some((l) => l.convertedAt)) throw errors.badRequest('Среди выбранных лидов есть конвертированные — их статус менять нельзя')
    newStatus = { id: status.id, name: status.name }
  }

  let updated = 0
  let skipped = 0
  await prisma.$transaction(async (tx) => {
    for (const lead of leads) {
      const patch: { responsibleId?: string; statusId?: string } = {}
      if (newResponsibleId && newResponsibleId !== lead.responsibleId) patch.responsibleId = newResponsibleId
      if (newStatus && newStatus.id !== lead.statusId) patch.statusId = newStatus.id
      if (!Object.keys(patch).length) {
        skipped++
        continue
      }
      await tx.lead.update({ where: { id: lead.id, organizationId }, data: patch })
      if (patch.responsibleId) {
        const responsible = await tx.user.findFirst({ where: { id: patch.responsibleId }, select: { firstName: true, lastName: true, middleName: true } })
        await writeAudit(tx, {
          organizationId,
          actorUserId: actor.id,
          action: AuditAction.RESPONSIBLE_CHANGED,
          entityType: EntityType.LEAD,
          entityId: lead.id,
          field: 'массовое изменение',
          newValue: responsible ? fullName(responsible) : null,
        })
      }
      if (patch.statusId) {
        await writeAudit(tx, {
          organizationId,
          actorUserId: actor.id,
          action: AuditAction.STATUS_CHANGED,
          entityType: EntityType.LEAD,
          entityId: lead.id,
          field: 'массовое изменение',
          newValue: newStatus!.name,
        })
      }
      updated++
    }
  })

  return { updated, skipped }
}

// ─── Конвертация лида в сделку (ТЗ §8.4, атомарно) ───

export interface ConvertLeadData {
  dealTitle?: string
  amount?: string | null
  pipelineId?: string
  stageId?: string
  contactName?: string | null
  companyName?: string | null
}

export interface ConvertLeadResult {
  dealId: string
  contactId: string
  companyId: string | null
  contactCreated: boolean
  companyCreated: boolean
}

export async function convertLead(actor: Actor, scope: Scope, id: string, data: ConvertLeadData): Promise<ConvertLeadResult> {
  const organizationId = actor.organizationId
  const target = await loadLead(actor, id)
  if (target.deletedAt) throw errors.notFound('Лид в корзине')
  if (target.convertedAt) throw errors.conflict('Лид уже конвертирован в сделку')
  if (target.status.kind !== 'OPEN') throw errors.badRequest('Конвертировать можно только открытый лид')
  await assertRecordVisible(actor, scope, target)

  const db = org(organizationId)
  // Воронка: указанная или по умолчанию
  const pipeline = data.pipelineId
    ? await db.salesPipeline.findFirst({ where: { id: data.pipelineId, deletedAt: null } })
    : (await db.salesPipeline.findFirst({ where: { deletedAt: null, isDefault: true } })) ??
      (await db.salesPipeline.findFirst({ where: { deletedAt: null }, orderBy: { sortOrder: 'asc' } }))
  if (!pipeline) throw errors.badRequest('Не настроена ни одна воронка продаж')

  // Этап: указанный (той же воронки) или первый этап воронки
  const stage = data.stageId
    ? await db.salesPipelineStage.findFirst({ where: { id: data.stageId, pipelineId: pipeline.id } })
    : await db.salesPipelineStage.findFirst({ where: { pipelineId: pipeline.id }, orderBy: { sortOrder: 'asc' } })
  if (!stage) throw errors.badRequest('В воронке нет ни одного этапа')

  let amount: string | null = null
  const amountValue = data.amount?.trim() ? data.amount.trim().replace(/\s/g, '').replace(',', '.') : null
  if (amountValue) {
    const parsed = Number(amountValue)
    if (!Number.isFinite(parsed) || parsed < 0) throw errors.badRequest('Некорректная сумма сделки')
    amount = parsed.toFixed(2)
  }

  const result = await prisma.$transaction(async (tx) => {
    // 1. Компания: нормализованное название из диалога или лида — без дублей (ТЗ §8.4)
    const companyName = (data.companyName ?? target.companyName)?.trim() || null
    let companyId: string | null = null
    let companyCreated = false
    const normalizedCompany = normalizeCompanyName(companyName)
    if (normalizedCompany) {
      const candidates = await tx.company.findMany({
        where: { organizationId, deletedAt: null, name: { contains: normalizedCompany.slice(0, 30), mode: 'insensitive' } },
        select: { id: true, name: true },
        take: 5,
      })
      const matched = candidates.find((c) => normalizeCompanyName(c.name) === normalizedCompany)
      if (matched) {
        companyId = matched.id
      } else {
        const created = await tx.company.create({
          data: { organizationId, name: companyName!, responsibleId: target.responsibleId ?? actor.id },
        })
        companyId = created.id
        companyCreated = true
        await writeAudit(tx, {
          organizationId,
          actorUserId: actor.id,
          action: AuditAction.CREATED,
          entityType: EntityType.COMPANY,
          entityId: created.id,
          newValue: created.name,
          field: 'создана при конвертации лида',
        })
      }
    }

    // 2. Контакт: телефон → email → создание (защита от дублей, ТЗ §8.4)
    const phoneNormalized = normalizePhone(target.phone)
    const emailNormalized = normalizeEmail(target.email)
    let contactId: string
    let contactCreated = false
    let contact = null as null | { id: string }
    if (phoneNormalized) {
      contact = await tx.contact.findFirst({ where: { organizationId, phoneNormalized, deletedAt: null, mergedIntoId: null }, select: { id: true } })
    }
    if (!contact && emailNormalized) {
      contact = await tx.contact.findFirst({ where: { organizationId, emailNormalized, deletedAt: null, mergedIntoId: null }, select: { id: true } })
    }
    if (!contact) {
      const clientName = (data.contactName ?? target.clientName)?.trim() || 'Без имени'
      const nameParts = clientName.split(/\s+/).filter(Boolean)
      const createdContact = await tx.contact.create({
        data: {
          organizationId,
          firstName: nameParts[1] ?? nameParts[0] ?? 'Без имени',
          lastName: nameParts.length > 1 ? nameParts[0] : null,
          middleName: nameParts.length > 2 ? nameParts.slice(2).join(' ') : null,
          phone: target.phone,
          phoneNormalized,
          email: target.email,
          emailNormalized,
          companyId,
          comment: target.comment,
          sourceId: target.sourceId,
          responsibleId: target.responsibleId ?? actor.id,
        },
      })
      contactId = createdContact.id
      contactCreated = true
      await writeAudit(tx, {
        organizationId,
        actorUserId: actor.id,
        action: AuditAction.CREATED,
        entityType: EntityType.CONTACT,
        entityId: createdContact.id,
        newValue: clientName,
        field: 'создан при конвертации лида',
      })
    } else {
      contactId = contact.id
    }

    // 3. Сделка с сохранением связи с исходным лидом
    const dealTitle = data.dealTitle?.trim() || target.title
    const deal = await tx.deal.create({
      data: {
        organizationId,
        title: dealTitle,
        amount,
        currency: 'RUB',
        contactId,
        companyId,
        responsibleId: target.responsibleId ?? actor.id,
        pipelineId: pipeline.id,
        stageId: stage.id,
        sourceId: target.sourceId,
        comment: target.comment,
        leadId: target.id,
      },
    })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.CREATED,
      entityType: EntityType.DEAL,
      entityId: deal.id,
      newValue: deal.title,
      field: 'создана из лида',
    })

    // 4. Лид: статус «Конвертирован» + связи (ТЗ §8.4)
    const convertedStatus = await tx.leadStatus.findFirst({
      where: { organizationId, kind: 'CONVERTED' },
      orderBy: { sortOrder: 'asc' },
    })
    if (!convertedStatus) throw errors.badRequest('Не настроен статус «Конвертирован» — добавьте его в настройках этапов лидов')
    await tx.lead.update({
      where: { id: target.id, organizationId },
      data: { statusId: convertedStatus.id, convertedAt: new Date(), contactId, companyId },
    })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.CONVERTED,
      entityType: EntityType.LEAD,
      entityId: target.id,
      oldValue: target.title,
      newValue: deal.title,
    })

    return { dealId: deal.id, contactId, companyId, contactCreated, companyCreated }
  })

  return result
}

// ─── Карточка лида (ТЗ §8.3) ───

export async function getLeadCard(actor: Actor, scope: Scope, id: string) {
  const lead = await loadLead(actor, id)
  await assertRecordVisible(actor, scope, lead)
  const db = org(actor.organizationId)

  const [deals, activities] = await Promise.all([
    db.deal.findMany({
      where: { leadId: id, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: { stage: { select: { name: true, color: true } } },
    }),
    db.activity.findMany({
      where: { leadId: id },
      orderBy: { startAt: 'desc' },
      take: 10,
      include: { type: { select: { name: true } }, responsible: { select: { firstName: true, lastName: true } } },
    }),
  ])

  return {
    lead: leadDto(lead),
    deals: deals.map((d) => ({
      id: d.id,
      title: d.title,
      amount: d.amount?.toString() ?? null,
      stageName: d.stage.name,
      stageColor: d.stage.color,
      createdAt: d.createdAt.toISOString(),
    })),
    activities: activities.map((a) => ({
      id: a.id,
      title: a.title,
      typeName: a.type.name,
      startAt: a.startAt.toISOString(),
      status: a.status,
      responsibleName: fullName(a.responsible),
    })),
  }
}
