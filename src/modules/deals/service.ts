import { EntityType } from '@prisma/client'
import type { Prisma } from '@prisma/client'
import { prisma, org } from '@/lib/db'
import { errors } from '@/lib/errors'
import { AuditAction, writeAudit, diffFields, responsibleNameMap } from '@/lib/audit'
import { responsibleFilter, scopeFor, assertRecordVisible } from '@/lib/permissions'
import type { SessionContext } from '@/lib/auth'
import { fullName } from '@/lib/phone'

type Actor = SessionContext['user']
type Scope = 'ALL' | 'DEPARTMENT' | 'OWN' | null

const responsibleSelect = { select: { id: true, firstName: true, lastName: true, middleName: true } } as const
const stageSelect = { select: { id: true, name: true, color: true, kind: true, sortOrder: true } } as const

type DealWithRelations = Prisma.DealGetPayload<{
  include: {
    stage: typeof stageSelect
    pipeline: { select: { id: true; name: true } }
    contact: { select: { id: true; firstName: true; lastName: true } }
    company: { select: { id: true; name: true } }
    source: { select: { id: true; name: true } }
    lossReason: { select: { id: true; name: true } }
    responsible: typeof responsibleSelect }
}>

export interface DealDto {
  id: string
  title: string
  amount: string | null
  currency: string
  contactId: string | null
  contactName: string | null
  companyId: string | null
  companyName: string | null
  pipelineId: string
  pipelineName: string
  stageId: string
  stageName: string
  stageColor: string
  stageKind: string
  sourceId: string | null
  sourceName: string | null
  expectedCloseDate: string | null
  closedAt: string | null
  closeResult: string | null
  lossReasonId: string | null
  lossReasonName: string | null
  comment: string | null
  leadId: string | null
  responsibleId: string
  responsibleName: string
  deletedAt: string | null
  createdAt: string
  updatedAt: string
}

export function dealDto(deal: DealWithRelations): DealDto {
  return {
    id: deal.id,
    title: deal.title,
    amount: deal.amount?.toString() ?? null,
    currency: deal.currency,
    contactId: deal.contactId,
    contactName: deal.contact ? fullName(deal.contact) : null,
    companyId: deal.companyId,
    companyName: deal.company?.name ?? null,
    pipelineId: deal.pipelineId,
    pipelineName: deal.pipeline.name,
    stageId: deal.stageId,
    stageName: deal.stage.name,
    stageColor: deal.stage.color,
    stageKind: deal.stage.kind,
    sourceId: deal.sourceId,
    sourceName: deal.source?.name ?? null,
    expectedCloseDate: deal.expectedCloseDate?.toISOString().slice(0, 10) ?? null,
    closedAt: deal.closedAt?.toISOString() ?? null,
    closeResult: deal.closeResult,
    lossReasonId: deal.lossReasonId,
    lossReasonName: deal.lossReason?.name ?? null,
    comment: deal.comment,
    leadId: deal.leadId,
    responsibleId: deal.responsibleId,
    responsibleName: fullName(deal.responsible),
    deletedAt: deal.deletedAt?.toISOString() ?? null,
    createdAt: deal.createdAt.toISOString(),
    updatedAt: deal.updatedAt.toISOString(),
  }
}

const includeRelations = {
  stage: stageSelect,
  pipeline: { select: { id: true, name: true } },
  contact: { select: { id: true, firstName: true, lastName: true } },
  company: { select: { id: true, name: true } },
  source: { select: { id: true, name: true } },
  lossReason: { select: { id: true, name: true } },
  responsible: responsibleSelect,
} as const

export async function loadDeal(actor: Actor, id: string): Promise<DealWithRelations> {
  const db = org(actor.organizationId)
  const deal = await db.deal.findFirst({ where: { id }, include: includeRelations })
  if (!deal) throw errors.notFound('Сделка не найдена')
  return deal
}

// ─── Список ───

export interface ListDealsOptions {
  page: number
  pageSize: number
  q?: string
  pipelineId?: string
  stageId?: string
  responsibleId?: string
  contactId?: string
  companyId?: string
  closeResult?: string
  deleted?: boolean
  sort?: 'createdAt' | 'updatedAt' | 'title' | 'amount'
  dir?: 'asc' | 'desc'
}

export async function listDeals(actor: Actor, options: ListDealsOptions): Promise<{ items: DealDto[]; total: number }> {
  const db = org(actor.organizationId)
  const scope = await scopeFor(actor, 'deals')
  const responsibleIds = await responsibleFilter(actor, scope)

  const where: Prisma.DealWhereInput = {
    deletedAt: options.deleted ? { not: null } : null,
    ...(responsibleIds !== undefined
      ? { responsibleId: typeof responsibleIds === 'string' ? responsibleIds : { in: responsibleIds } }
      : {}),
    ...(options.responsibleId ? { responsibleId: options.responsibleId } : {}),
    ...(options.pipelineId ? { pipelineId: options.pipelineId } : {}),
    ...(options.stageId ? { stageId: options.stageId } : {}),
    ...(options.contactId ? { contactId: options.contactId } : {}),
    ...(options.companyId ? { companyId: options.companyId } : {}),
    ...(options.closeResult === 'WON' || options.closeResult === 'LOST' ? { closeResult: options.closeResult } : {}),
    ...(options.closeResult === 'OPEN' ? { closedAt: null } : {}),
    ...(options.q
      ? {
          OR: [
            { title: { contains: options.q, mode: 'insensitive' } },
            { comment: { contains: options.q, mode: 'insensitive' } },
            { contact: { firstName: { contains: options.q, mode: 'insensitive' } } },
            { contact: { lastName: { contains: options.q, mode: 'insensitive' } } },
            { company: { name: { contains: options.q, mode: 'insensitive' } } },
          ],
        }
      : {}),
  }
  const orderBy: Prisma.DealOrderByWithRelationInput = { [options.sort ?? 'createdAt']: options.dir ?? 'desc' }

  const [rows, total] = await Promise.all([
    db.deal.findMany({
      where,
      include: includeRelations,
      orderBy,
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    }),
    db.deal.count({ where }),
  ])
  return { items: rows.map(dealDto), total }
}

// ─── Kanban (ТЗ §9) ───

export interface DealsKanbanOptions {
  pipelineId?: string
  search?: string
  responsibleId?: string
  perColumn?: number
}

export async function getDealsKanban(actor: Actor, options: DealsKanbanOptions) {
  const db = org(actor.organizationId)
  const scope = await scopeFor(actor, 'deals')
  const responsibleIds = await responsibleFilter(actor, scope)
  const perColumn = Math.min(Math.max(options.perColumn ?? 30, 5), 100)

  // Воронка: указанная или по умолчанию
  const pipeline = options.pipelineId
    ? await db.salesPipeline.findFirst({ where: { id: options.pipelineId, deletedAt: null } })
    : (await db.salesPipeline.findFirst({ where: { deletedAt: null, isDefault: true } })) ??
      (await db.salesPipeline.findFirst({ where: { deletedAt: null }, orderBy: { sortOrder: 'asc' } }))
  if (!pipeline) throw errors.badRequest('Не настроена ни одна воронка продаж')

  const scopeWhere: Prisma.DealWhereInput = {
    deletedAt: null,
    ...(responsibleIds !== undefined
      ? { responsibleId: typeof responsibleIds === 'string' ? responsibleIds : { in: responsibleIds } }
      : {}),
    ...(options.responsibleId ? { responsibleId: options.responsibleId } : {}),
    ...(options.search
      ? {
          OR: [
            { title: { contains: options.search, mode: 'insensitive' } },
            { contact: { firstName: { contains: options.search, mode: 'insensitive' } } },
            { contact: { lastName: { contains: options.search, mode: 'insensitive' } } },
            { company: { name: { contains: options.search, mode: 'insensitive' } } },
          ],
        }
      : {}),
  }

  const stages = await db.salesPipelineStage.findMany({
    where: { pipelineId: pipeline.id },
    orderBy: { sortOrder: 'asc' },
  })

  const columns = await Promise.all(
    stages.map(async (stage) => {
      const stageWhere: Prisma.DealWhereInput = { AND: [{ pipelineId: pipeline.id }, { stageId: stage.id }, scopeWhere] }
      const [total, cards, sum] = await Promise.all([
        db.deal.count({ where: stageWhere }),
        db.deal.findMany({
          where: stageWhere,
          include: includeRelations,
          orderBy: { createdAt: 'desc' },
          take: perColumn,
        }),
        db.deal.aggregate({ where: stageWhere, _sum: { amount: true } }),
      ])
      return {
        id: stage.id,
        name: stage.name,
        color: stage.color,
        kind: stage.kind,
        sortOrder: stage.sortOrder,
        total,
        amountSum: sum._sum.amount?.toString() ?? null,
        cards: cards.map(dealDto),
      }
    }),
  )

  return {
    pipeline: { id: pipeline.id, name: pipeline.name, isDefault: pipeline.isDefault },
    columns,
  }
}

// ─── Создание ───

export interface DealData {
  title: string
  amount?: string | null
  currency?: string
  contactId?: string | null
  companyId?: string | null
  pipelineId?: string
  stageId?: string
  sourceId?: string | null
  expectedCloseDate?: string | null
  comment?: string | null
  responsibleId?: string
}

function parseAmount(amount?: string | null): string | null {
  const value = amount?.trim() ? amount.trim().replace(/\s/g, '').replace(',', '.') : null
  if (!value) return null
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) throw errors.badRequest('Некорректная сумма сделки')
  return parsed.toFixed(2)
}

function parseDate(date?: string | null): Date | null {
  if (!date?.trim()) return null
  const parsed = new Date(date)
  if (Number.isNaN(parsed.getTime())) throw errors.badRequest('Некорректная дата закрытия')
  return parsed
}

export async function createDeal(actor: Actor, data: DealData): Promise<DealDto> {
  const organizationId = actor.organizationId
  const db = org(organizationId)

  const responsibleId = data.responsibleId ?? actor.id
  const responsible = await db.user.findFirst({ where: { id: responsibleId, isActive: true } })
  if (!responsible) throw errors.badRequest('Указанный ответственный не найден или заблокирован')

  if (data.contactId) {
    const contact = await db.contact.findFirst({ where: { id: data.contactId, deletedAt: null, mergedIntoId: null } })
    if (!contact) throw errors.badRequest('Указанный контакт не найден')
  }
  if (data.companyId) {
    const company = await db.company.findFirst({ where: { id: data.companyId, deletedAt: null } })
    if (!company) throw errors.badRequest('Указанная компания не найдена')
  }
  if (data.sourceId) {
    const source = await db.leadSource.findFirst({ where: { id: data.sourceId } })
    if (!source) throw errors.badRequest('Указанный источник не найден')
  }

  const pipeline = data.pipelineId
    ? await db.salesPipeline.findFirst({ where: { id: data.pipelineId, deletedAt: null } })
    : (await db.salesPipeline.findFirst({ where: { deletedAt: null, isDefault: true } })) ??
      (await db.salesPipeline.findFirst({ where: { deletedAt: null }, orderBy: { sortOrder: 'asc' } }))
  if (!pipeline) throw errors.badRequest('Не настроена ни одна воронка продаж')

  const stage = data.stageId
    ? await db.salesPipelineStage.findFirst({ where: { id: data.stageId, pipelineId: pipeline.id } })
    : await db.salesPipelineStage.findFirst({ where: { pipelineId: pipeline.id }, orderBy: { sortOrder: 'asc' } })
  if (!stage) throw errors.badRequest('В воронке нет ни одного этапа')
  if (stage.kind !== 'OPEN') throw errors.badRequest('Новую сделку нельзя поместить в закрытый этап')

  const deal = await prisma.deal.create({
    data: {
      organizationId,
      title: data.title,
      amount: parseAmount(data.amount),
      currency: data.currency || 'RUB',
      contactId: data.contactId ?? null,
      companyId: data.companyId ?? null,
      pipelineId: pipeline.id,
      stageId: stage.id,
      sourceId: data.sourceId ?? null,
      expectedCloseDate: parseDate(data.expectedCloseDate),
      comment: data.comment?.trim() || null,
      responsibleId,
    },
    include: includeRelations,
  })

  await prisma.$transaction(async (tx) => {
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.CREATED,
      entityType: EntityType.DEAL,
      entityId: deal.id,
      newValue: deal.title,
    })
  })

  return dealDto(deal)
}

// ─── Редактирование ───

export interface DealUpdateData {
  title?: string
  amount?: string | null
  currency?: string
  contactId?: string | null
  companyId?: string | null
  stageId?: string
  sourceId?: string | null
  expectedCloseDate?: string | null
  comment?: string | null
  responsibleId?: string
}

export async function updateDeal(actor: Actor, scope: Scope, id: string, data: DealUpdateData): Promise<DealDto> {
  const organizationId = actor.organizationId
  const target = await loadDeal(actor, id)
  if (target.deletedAt) throw errors.notFound('Сделка не найдена (в корзине)')
  await assertRecordVisible(actor, scope, target)

  if (data.responsibleId && data.responsibleId !== target.responsibleId) {
    const db = org(organizationId)
    const responsible = await db.user.findFirst({ where: { id: data.responsibleId, isActive: true } })
    if (!responsible) throw errors.badRequest('Указанный ответственный не найден или заблокирован')
  }
  if (data.contactId) {
    const db = org(organizationId)
    const contact = await db.contact.findFirst({ where: { id: data.contactId, deletedAt: null, mergedIntoId: null } })
    if (!contact) throw errors.badRequest('Указанный контакт не найден')
  }
  if (data.companyId) {
    const db = org(organizationId)
    const company = await db.company.findFirst({ where: { id: data.companyId, deletedAt: null } })
    if (!company) throw errors.badRequest('Указанная компания не найдена')
  }
  if (data.sourceId) {
    const db = org(organizationId)
    const source = await db.leadSource.findFirst({ where: { id: data.sourceId } })
    if (!source) throw errors.badRequest('Указанный источник не найден')
  }

  // Смена этапа: только в открытых сделках и в рамках той же воронки (ТЗ §9)
  let newStageId = target.stageId
  if (data.stageId && data.stageId !== target.stageId) {
    const db = org(organizationId)
    const stage = await db.salesPipelineStage.findFirst({ where: { id: data.stageId, pipelineId: target.pipelineId } })
    if (!stage) throw errors.badRequest('Этап должен принадлежать воронке сделки')
    if (target.closedAt) throw errors.badRequest('Сделка уже закрыта — этап изменить нельзя')
    if (stage.kind !== 'OPEN') throw errors.badRequest('Перевод в закрытый этап выполняется через «Закрыть сделку»')
    newStageId = stage.id
  }

  const after = {
    title: data.title ?? target.title,
    amount: data.amount !== undefined ? parseAmount(data.amount) : (target.amount?.toString() ?? null),
    currency: data.currency ?? target.currency,
    contactId: data.contactId !== undefined ? data.contactId : target.contactId,
    companyId: data.companyId !== undefined ? data.companyId : target.companyId,
    stageId: newStageId,
    sourceId: data.sourceId !== undefined ? data.sourceId : target.sourceId,
    expectedCloseDate: data.expectedCloseDate !== undefined ? parseDate(data.expectedCloseDate) : target.expectedCloseDate,
    comment: data.comment !== undefined ? data.comment?.trim() || null : target.comment,
    responsibleId: data.responsibleId ?? target.responsibleId,
  }

  const updated = await prisma.$transaction(async (tx) => {
    const names = await responsibleNameMap(organizationId, [target.responsibleId, after.responsibleId])
    const changes = diffFields(target as unknown as Record<string, unknown>, after as unknown as Record<string, unknown>, {
      responsibleId: (value) => (value == null ? null : names.get(String(value)) ?? null),
    })
    for (const change of changes) {
      if (change.field === 'stageId') {
        await writeAudit(tx, {
          organizationId,
          actorUserId: actor.id,
          action: AuditAction.STAGE_CHANGED,
          entityType: EntityType.DEAL,
          entityId: target.id,
          oldValue: target.stage.name,
          newValue: null,
        })
        continue
      }
      await writeAudit(tx, {
        organizationId,
        actorUserId: actor.id,
        action: AuditAction.UPDATED,
        entityType: EntityType.DEAL,
        entityId: target.id,
        field: change.field,
        oldValue: change.oldValue,
        newValue: change.newValue,
      })
    }
    if (after.responsibleId !== target.responsibleId) {
      const responsible = await tx.user.findFirst({ where: { id: after.responsibleId }, select: { firstName: true, lastName: true, middleName: true } })
      await writeAudit(tx, {
        organizationId,
        actorUserId: actor.id,
        action: AuditAction.RESPONSIBLE_CHANGED,
        entityType: EntityType.DEAL,
        entityId: target.id,
        oldValue: fullName(target.responsible),
        newValue: responsible ? fullName(responsible) : null,
      })
    }
    return tx.deal.update({
      where: { id: target.id, organizationId },
      data: after,
      include: includeRelations,
    })
  })

  return dealDto(updated)
}

// ─── Перемещение между этапами (drag-and-drop, ТЗ §9) ───

export async function moveDeal(actor: Actor, scope: Scope, id: string, stageId: string): Promise<DealDto> {
  const organizationId = actor.organizationId
  const target = await loadDeal(actor, id)
  if (target.deletedAt) throw errors.notFound('Сделка не найдена')
  if (target.closedAt) throw errors.badRequest('Сделка уже закрыта — перемещение недоступно')
  await assertRecordVisible(actor, scope, target)
  if (target.stageId === stageId) return dealDto(target)

  const db = org(organizationId)
  const stage = await db.salesPipelineStage.findFirst({ where: { id: stageId, pipelineId: target.pipelineId } })
  if (!stage) throw errors.badRequest('Этап должен принадлежать воронке сделки')
  if (stage.kind !== 'OPEN') {
    throw errors.badRequest(`Этап «${stage.name}» — закрытый. Используйте «Закрыть сделку» с указанием результата и причины`)
  }

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.deal.update({
      where: { id: target.id, organizationId },
      data: { stageId },
      include: includeRelations,
    })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.STAGE_CHANGED,
      entityType: EntityType.DEAL,
      entityId: target.id,
      oldValue: target.stage.name,
      newValue: stage.name,
    })
    return result
  })
  return dealDto(updated)
}

// ─── Закрытие сделки (ТЗ §9: успех/проигрыш + причина) ───

export interface CloseDealData {
  result: 'WON' | 'LOST'
  lossReasonId?: string | null
  comment?: string | null
}

export async function closeDeal(actor: Actor, scope: Scope, id: string, data: CloseDealData): Promise<DealDto> {
  const organizationId = actor.organizationId
  const target = await loadDeal(actor, id)
  if (target.deletedAt) throw errors.notFound('Сделка не найдена')
  if (target.closedAt) throw errors.conflict(`Сделка уже закрыта (${target.closeResult === 'WON' ? 'успешно' : 'проиграна'})`)
  await assertRecordVisible(actor, scope, target)

  const db = org(organizationId)
  // Закрывающий этап воронки
  const finalStage = await db.salesPipelineStage.findFirst({
    where: { pipelineId: target.pipelineId, kind: data.result === 'WON' ? 'WON' : 'LOST' },
    orderBy: { sortOrder: 'asc' },
  })
  if (!finalStage) {
    throw errors.badRequest(
      data.result === 'WON'
        ? 'В воронке нет этапа с типом «Успешно» — добавьте его в настройках воронки'
        : 'В воронке нет этапа с типом «Проиграна» — добавьте его в настройках воронки',
    )
  }

  if (data.result === 'LOST') {
    if (!data.lossReasonId) throw errors.badRequest('Укажите причину проигрыша')
    const reason = await db.lossReason.findFirst({ where: { id: data.lossReasonId } })
    if (!reason) throw errors.badRequest('Указанная причина отказа не найдена')
  }

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.deal.update({
      where: { id: target.id, organizationId },
      data: {
        closeResult: data.result,
        closedAt: new Date(),
        stageId: finalStage.id,
        lossReasonId: data.result === 'LOST' ? data.lossReasonId! : null,
        ...(data.comment !== undefined && data.comment !== null ? { comment: data.comment.trim() || null } : {}),
      },
      include: includeRelations,
    })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.DEAL_CLOSED,
      entityType: EntityType.DEAL,
      entityId: target.id,
      oldValue: target.stage.name,
      newValue: data.result === 'WON' ? 'Успешно' : `Проигрыш: ${result.lossReason?.name ?? ''}`.trim(),
    })
    return result
  })
  return dealDto(updated)
}

// ─── Мягкое удаление / восстановление ───

export async function deleteDeal(actor: Actor, scope: Scope, id: string): Promise<void> {
  const organizationId = actor.organizationId
  const target = await loadDeal(actor, id)
  if (target.deletedAt) throw errors.notFound('Сделка уже в корзине')
  await assertRecordVisible(actor, scope, target)

  await prisma.$transaction(async (tx) => {
    await tx.deal.update({ where: { id: target.id, organizationId }, data: { deletedAt: new Date() } })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.DELETED,
      entityType: EntityType.DEAL,
      entityId: target.id,
      oldValue: target.title,
    })
  })
}

export async function restoreDeal(actor: Actor, scope: Scope, id: string): Promise<DealDto> {
  const organizationId = actor.organizationId
  const target = await loadDeal(actor, id)
  if (!target.deletedAt) throw errors.notFound('Удалённая сделка не найдена')
  await assertRecordVisible(actor, scope, target)

  const restored = await prisma.$transaction(async (tx) => {
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.RESTORED,
      entityType: EntityType.DEAL,
      entityId: target.id,
      newValue: target.title,
    })
    return tx.deal.update({
      where: { id: target.id, organizationId },
      data: { deletedAt: null },
      include: includeRelations,
    })
  })
  return dealDto(restored)
}

// ─── Массовые операции ───

export interface BulkDealsData {
  ids: string[]
  responsibleId?: string
  stageId?: string
}

export async function bulkUpdateDeals(actor: Actor, scope: Scope, data: BulkDealsData): Promise<{ updated: number; skipped: number }> {
  const organizationId = actor.organizationId
  if (!data.ids.length) throw errors.badRequest('Не выбрано ни одной сделки')
  if (data.ids.length > 100) throw errors.badRequest('За один раз можно изменить не более 100 сделок')
  if (!data.responsibleId && !data.stageId) throw errors.badRequest('Укажите нового ответственного или этап')

  const db = org(organizationId)
  const deals = await db.deal.findMany({ where: { id: { in: data.ids }, deletedAt: null } })
  if (deals.length !== data.ids.length) throw errors.badRequest('Часть выбранных сделок не найдена или удалена')
  for (const deal of deals) {
    await assertRecordVisible(actor, scope, deal)
  }

  let newResponsibleId: string | undefined
  if (data.responsibleId) {
    const responsible = await db.user.findFirst({ where: { id: data.responsibleId, isActive: true } })
    if (!responsible) throw errors.badRequest('Указанный ответственный не найден или заблокирован')
    newResponsibleId = data.responsibleId
  }

  let newStage: { id: string; name: string } | undefined
  if (data.stageId) {
    const stage = await db.salesPipelineStage.findFirst({ where: { id: data.stageId } })
    if (!stage) throw errors.badRequest('Указанный этап не найден')
    if (stage.kind !== 'OPEN') throw errors.badRequest('Перевод в закрытый этап выполняется через «Закрыть сделку»')
    if (deals.some((d) => d.pipelineId !== stage.pipelineId)) {
      throw errors.badRequest('Выбранные сделки принадлежат разным воронкам — массовую смену этапа можно выполнять только внутри одной воронки')
    }
    if (deals.some((d) => d.closedAt)) throw errors.badRequest('Среди выбранных сделок есть закрытые — их этап менять нельзя')
    newStage = { id: stage.id, name: stage.name }
  }

  let updated = 0
  let skipped = 0
  await prisma.$transaction(async (tx) => {
    for (const deal of deals) {
      const patch: { responsibleId?: string; stageId?: string } = {}
      if (newResponsibleId && newResponsibleId !== deal.responsibleId) patch.responsibleId = newResponsibleId
      if (newStage && newStage.id !== deal.stageId) patch.stageId = newStage.id
      if (!Object.keys(patch).length) {
        skipped++
        continue
      }
      await tx.deal.update({ where: { id: deal.id, organizationId }, data: patch })
      if (patch.responsibleId) {
        const responsible = await tx.user.findFirst({ where: { id: patch.responsibleId }, select: { firstName: true, lastName: true, middleName: true } })
        await writeAudit(tx, {
          organizationId,
          actorUserId: actor.id,
          action: AuditAction.RESPONSIBLE_CHANGED,
          entityType: EntityType.DEAL,
          entityId: deal.id,
          field: 'массовое изменение',
          newValue: responsible ? fullName(responsible) : null,
        })
      }
      if (patch.stageId) {
        await writeAudit(tx, {
          organizationId,
          actorUserId: actor.id,
          action: AuditAction.STAGE_CHANGED,
          entityType: EntityType.DEAL,
          entityId: deal.id,
          field: 'массовое изменение',
          newValue: newStage!.name,
        })
      }
      updated++
    }
  })

  return { updated, skipped }
}

// ─── Карточка сделки (ТЗ §9) ───

export async function getDealCard(actor: Actor, scope: Scope, id: string) {
  const deal = await loadDeal(actor, id)
  await assertRecordVisible(actor, scope, deal)
  const db = org(actor.organizationId)

  const activities = await db.activity.findMany({
    where: { dealId: id },
    orderBy: { startAt: 'desc' },
    take: 10,
    include: { type: { select: { name: true } }, responsible: { select: { firstName: true, lastName: true } } },
  })

  // История этапов: записи STAGE_CHANGED и DEAL_CLOSED по сделке
  const stageHistory = await db.auditLog.findMany({
    where: { entityType: 'DEAL', entityId: id, action: { in: ['stage_changed', 'deal_closed'] } },
    orderBy: { createdAt: 'desc' },
    take: 20,
    include: { actor: { select: { firstName: true, lastName: true } } },
  })

  return {
    deal: dealDto(deal),
    activities: activities.map((a) => ({
      id: a.id,
      title: a.title,
      typeName: a.type.name,
      startAt: a.startAt.toISOString(),
      status: a.status,
      responsibleName: fullName(a.responsible),
    })),
    stageHistory: stageHistory.map((h) => ({
      id: h.id,
      action: h.action,
      oldValue: h.oldValue,
      newValue: h.newValue,
      actorName: h.actor ? fullName(h.actor) : 'Система',
      createdAt: h.createdAt.toISOString(),
    })),
  }
}
