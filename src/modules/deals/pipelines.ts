import { prisma, org } from '@/lib/db'
import { errors } from '@/lib/errors'
import { AuditAction, writeAudit } from '@/lib/audit'
import type { SessionContext } from '@/lib/auth'

// Управление воронками продаж и причинами отказа (ТЗ §9, право settings:manage)

type Actor = SessionContext['user']

export interface PipelineDto {
  id: string
  name: string
  isDefault: boolean
  sortOrder: number
  stages: { id: string; name: string; color: string; kind: string; sortOrder: number; dealsCount: number }[]
  dealsCount: number
}

export async function listPipelines(organizationId: string): Promise<PipelineDto[]> {
  const db = org(organizationId)
  const pipelines = await db.salesPipeline.findMany({
    where: { deletedAt: null },
    orderBy: { sortOrder: 'asc' },
    include: {
      stages: { orderBy: { sortOrder: 'asc' }, include: { _count: { select: { deals: { where: { deletedAt: null } } } } } },
      _count: { select: { deals: { where: { deletedAt: null } } } },
    },
  })
  return pipelines.map((p) => ({
    id: p.id,
    name: p.name,
    isDefault: p.isDefault,
    sortOrder: p.sortOrder,
    dealsCount: p._count.deals,
    stages: p.stages.map((s) => ({
      id: s.id,
      name: s.name,
      color: s.color,
      kind: s.kind,
      sortOrder: s.sortOrder,
      dealsCount: s._count.deals,
    })),
  }))
}

export async function createPipeline(actor: Actor, data: { name: string; isDefault?: boolean }): Promise<PipelineDto> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const name = data.name.trim()
  if (!name) throw errors.badRequest('Укажите название воронки')
  const existing = await db.salesPipeline.findFirst({ where: { name, deletedAt: null } })
  if (existing) throw errors.conflict(`Воронка «${name}» уже существует`)

  const maxOrder = await db.salesPipeline.aggregate({ _max: { sortOrder: true } })
  const pipeline = await prisma.$transaction(async (tx) => {
    if (data.isDefault) {
      await tx.salesPipeline.updateMany({ where: { organizationId, isDefault: true }, data: { isDefault: false } })
    }
    const created = await tx.salesPipeline.create({
      data: {
        organizationId,
        name,
        isDefault: data.isDefault ?? false,
        sortOrder: (maxOrder._max.sortOrder ?? 0) + 1,
      },
    })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.SETTINGS_CHANGED,
      field: 'pipeline_created',
      newValue: name,
    })
    return created
  })
  return (await listPipelines(organizationId)).find((p) => p.id === pipeline.id)!
}

export async function updatePipeline(actor: Actor, id: string, data: { name?: string; isDefault?: boolean }): Promise<void> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const target = await db.salesPipeline.findFirst({ where: { id, deletedAt: null } })
  if (!target) throw errors.notFound('Воронка не найдена')

  if (data.name && data.name.trim() !== target.name) {
    const existing = await db.salesPipeline.findFirst({ where: { name: data.name.trim(), deletedAt: null, id: { not: id } } })
    if (existing) throw errors.conflict(`Воронка «${data.name.trim()}» уже существует`)
  }

  await prisma.$transaction(async (tx) => {
    if (data.isDefault) {
      await tx.salesPipeline.updateMany({ where: { organizationId, isDefault: true, id: { not: id } }, data: { isDefault: false } })
    }
    await tx.salesPipeline.update({
      where: { id, organizationId },
      data: { name: data.name?.trim() || undefined, isDefault: data.isDefault ?? undefined },
    })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.SETTINGS_CHANGED,
      field: 'pipeline_updated',
      oldValue: target.name,
      newValue: data.name?.trim() ?? target.name,
    })
  })
}

export async function deletePipeline(actor: Actor, id: string): Promise<void> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const target = await db.salesPipeline.findFirst({ where: { id, deletedAt: null } })
  if (!target) throw errors.notFound('Воронка не найдена')

  const dealsCount = await db.deal.count({ where: { pipelineId: id, deletedAt: null } })
  if (dealsCount > 0) {
    throw errors.conflict(`В воронке «${target.name}» ${dealsCount} сделок. Перенесите их в другую воронку перед удалением`)
  }
  const total = await db.salesPipeline.count({ where: { organizationId, deletedAt: null } })
  if (total <= 1) throw errors.badRequest('Нельзя удалить последнюю воронку')

  await prisma.$transaction(async (tx) => {
    await tx.salesPipelineStage.deleteMany({ where: { pipelineId: id } })
    await tx.salesPipeline.delete({ where: { id, organizationId } })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.SETTINGS_CHANGED,
      field: 'pipeline_deleted',
      oldValue: target.name,
    })
  })
}

export async function setDefaultPipeline(actor: Actor, id: string): Promise<void> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const target = await db.salesPipeline.findFirst({ where: { id, deletedAt: null } })
  if (!target) throw errors.notFound('Воронка не найдена')
  await prisma.$transaction(async (tx) => {
    await tx.salesPipeline.updateMany({ where: { organizationId, isDefault: true }, data: { isDefault: false } })
    await tx.salesPipeline.update({ where: { id, organizationId }, data: { isDefault: true } })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.SETTINGS_CHANGED,
      field: 'pipeline_default',
      newValue: target.name,
    })
  })
}

export async function reorderPipelines(actor: Actor, ids: string[]): Promise<void> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const pipelines = await db.salesPipeline.findMany({ where: { deletedAt: null }, select: { id: true } })
  const known = new Set(pipelines.map((p) => p.id))
  if (ids.length !== pipelines.length || !ids.every((id) => known.has(id))) {
    throw errors.badRequest('Список воронок неполный или содержит неизвестные воронки')
  }
  await prisma.$transaction(async (tx) => {
    for (let i = 0; i < ids.length; i++) {
      await tx.salesPipeline.update({ where: { id: ids[i], organizationId }, data: { sortOrder: i + 1 } })
    }
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.SETTINGS_CHANGED,
      field: 'pipelines_reordered',
      newValue: ids.join(','),
    })
  })
}

// ─── Этапы воронки ───

export interface StageData {
  name: string
  color?: string
  kind?: 'OPEN' | 'WON' | 'LOST'
}

export async function createStage(actor: Actor, pipelineId: string, data: StageData): Promise<void> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const pipeline = await db.salesPipeline.findFirst({ where: { id: pipelineId, deletedAt: null } })
  if (!pipeline) throw errors.notFound('Воронка не найдена')
  const name = data.name.trim()
  if (!name) throw errors.badRequest('Укажите название этапа')
  const existing = await db.salesPipelineStage.findFirst({ where: { pipelineId, name } })
  if (existing) throw errors.conflict(`Этап «${name}» уже существует в этой воронке`)

  const maxOrder = await db.salesPipelineStage.aggregate({ where: { pipelineId }, _max: { sortOrder: true } })
  await prisma.$transaction(async (tx) => {
    await tx.salesPipelineStage.create({
      data: {
        organizationId,
        pipelineId,
        name,
        color: data.color || '#94a3b8',
        kind: data.kind || 'OPEN',
        sortOrder: (maxOrder._max.sortOrder ?? 0) + 1,
      },
    })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.SETTINGS_CHANGED,
      field: 'stage_created',
      newValue: `${pipeline.name}: ${name}`,
    })
  })
}

export async function updateStage(actor: Actor, id: string, data: Partial<StageData>): Promise<void> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const target = await db.salesPipelineStage.findFirst({ where: { id } })
  if (!target) throw errors.notFound('Этап не найден')

  if (data.name && data.name.trim() !== target.name) {
    const existing = await db.salesPipelineStage.findFirst({ where: { pipelineId: target.pipelineId, name: data.name.trim(), id: { not: id } } })
    if (existing) throw errors.conflict(`Этап «${data.name.trim()}» уже существует в этой воронке`)
  }

  // Нельзя менять kind у этапа со сделками — это нарушит целостность закрытых сделок
  if (data.kind && data.kind !== target.kind) {
    const dealsCount = await db.deal.count({ where: { stageId: id, deletedAt: null } })
    if (dealsCount > 0) {
      throw errors.badRequest(`В этапе «${target.name}» есть сделки. Тип этапа можно менять только у пустого этапа`)
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.salesPipelineStage.update({
      where: { id, organizationId },
      data: { name: data.name?.trim() || undefined, color: data.color || undefined, kind: data.kind || undefined },
    })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.SETTINGS_CHANGED,
      field: 'stage_updated',
      oldValue: target.name,
      newValue: data.name?.trim() ?? target.name,
    })
  })
}

export async function deleteStage(actor: Actor, id: string, targetStageId?: string): Promise<void> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const target = await db.salesPipelineStage.findFirst({ where: { id }, include: { pipeline: true } })
  if (!target) throw errors.notFound('Этап не найден')

  const dealsCount = await db.deal.count({ where: { stageId: id, deletedAt: null } })
  if (dealsCount > 0) {
    // ТЗ: удаление этапа требует целевой этап при наличии сделок
    if (!targetStageId) throw errors.badRequest(`В этапе «${target.name}» ${dealsCount} сделок. Укажите этап для их переноса`)
    const targetStage = await db.salesPipelineStage.findFirst({ where: { id: targetStageId, pipelineId: target.pipelineId } })
    if (!targetStage) throw errors.badRequest('Целевой этап должен принадлежать той же воронке')
    if (targetStageId === id) throw errors.badRequest('Целевой этап совпадает с удаляемым')
    if (targetStage.kind !== target.kind && target.kind !== 'OPEN') {
      throw errors.badRequest('Нельзя переносить сделки из закрытого этапа в этап другого типа')
    }

    await prisma.$transaction(async (tx) => {
      const deals = await tx.deal.findMany({ where: { stageId: id, deletedAt: null }, select: { id: true, closedAt: true } })
      for (const deal of deals) {
        await tx.deal.update({
          where: { id: deal.id, organizationId },
          data: { stageId: targetStageId, ...(targetStage.kind !== 'OPEN' && !deal.closedAt ? { closedAt: new Date(), closeResult: targetStage.kind === 'WON' ? 'WON' : 'LOST' } : {}) },
        })
        await writeAudit(tx, {
          organizationId,
          actorUserId: actor.id,
          action: AuditAction.STAGE_CHANGED,
          entityType: 'DEAL',
          entityId: deal.id,
          oldValue: target.name,
          newValue: targetStage.name,
        })
      }
      await tx.salesPipelineStage.delete({ where: { id, organizationId } })
      await writeAudit(tx, {
        organizationId,
        actorUserId: actor.id,
        action: AuditAction.SETTINGS_CHANGED,
        field: 'stage_deleted',
        oldValue: target.name,
        newValue: `сделки перенесены в «${targetStage.name}»`,
      })
    })
    return
  }

  await prisma.$transaction(async (tx) => {
    await tx.salesPipelineStage.delete({ where: { id, organizationId } })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.SETTINGS_CHANGED,
      field: 'stage_deleted',
      oldValue: target.name,
    })
  })
}

export async function reorderStages(actor: Actor, pipelineId: string, ids: string[]): Promise<void> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const stages = await db.salesPipelineStage.findMany({ where: { pipelineId }, select: { id: true, kind: true } })
  const known = new Map(stages.map((s) => [s.id, s.kind]))
  if (ids.length !== stages.length || !ids.every((id) => known.has(id))) {
    throw errors.badRequest('Список этапов неполный или содержит этапы другой воронки')
  }
  // Закрытые этапы (WON/LOST) должны оставаться в конце доски
  const openCount = stages.filter((s) => s.kind === 'OPEN').length
  const closedPositions = ids.slice(openCount).map((id) => known.get(id))
  if (closedPositions.some((kind) => kind === 'OPEN')) {
    throw errors.badRequest('Закрытые этапы (Успешно/Проиграна) должны располагаться после открытых')
  }
  await prisma.$transaction(async (tx) => {
    for (let i = 0; i < ids.length; i++) {
      await tx.salesPipelineStage.update({ where: { id: ids[i], organizationId }, data: { sortOrder: i + 1 } })
    }
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.SETTINGS_CHANGED,
      field: 'stages_reordered',
      newValue: ids.join(','),
    })
  })
}

// ─── Причины отказа ───

export interface LossReasonDto {
  id: string
  name: string
  dealsCount: number
}

export async function listLossReasons(organizationId: string): Promise<LossReasonDto[]> {
  const db = org(organizationId)
  const reasons = await db.lossReason.findMany({
    orderBy: { name: 'asc' },
    include: { _count: { select: { deals: { where: { deletedAt: null } } } } },
  })
  return reasons.map((r) => ({ id: r.id, name: r.name, dealsCount: r._count.deals }))
}

export async function createLossReason(actor: Actor, name: string): Promise<LossReasonDto> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const trimmed = name.trim()
  if (!trimmed) throw errors.badRequest('Укажите название причины')
  const existing = await db.lossReason.findFirst({ where: { name: trimmed } })
  if (existing) throw errors.conflict(`Причина «${trimmed}» уже существует`)
  const created = await prisma.lossReason.create({
    data: { organizationId, name: trimmed },
  })
  await prisma.$transaction(async (tx) => {
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.SETTINGS_CHANGED,
      field: 'loss_reason_created',
      newValue: trimmed,
    })
  })
  return { id: created.id, name: created.name, dealsCount: 0 }
}

export async function updateLossReason(actor: Actor, id: string, name: string): Promise<void> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const target = await db.lossReason.findFirst({ where: { id } })
  if (!target) throw errors.notFound('Причина не найдена')
  const trimmed = name.trim()
  if (!trimmed) throw errors.badRequest('Укажите название причины')
  if (trimmed !== target.name) {
    const existing = await db.lossReason.findFirst({ where: { name: trimmed, id: { not: id } } })
    if (existing) throw errors.conflict(`Причина «${trimmed}» уже существует`)
  }
  await prisma.$transaction(async (tx) => {
    await tx.lossReason.update({ where: { id, organizationId }, data: { name: trimmed } })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.SETTINGS_CHANGED,
      field: 'loss_reason_updated',
      oldValue: target.name,
      newValue: trimmed,
    })
  })
}

export async function deleteLossReason(actor: Actor, id: string): Promise<void> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const target = await db.lossReason.findFirst({ where: { id } })
  if (!target) throw errors.notFound('Причина не найдена')
  const dealsCount = await db.deal.count({ where: { lossReasonId: id, deletedAt: null } })
  if (dealsCount > 0) {
    throw errors.conflict(`Причина «${target.name}» используется в ${dealsCount} сделках и не может быть удалена`)
  }
  await prisma.$transaction(async (tx) => {
    await tx.lossReason.delete({ where: { id, organizationId } })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.SETTINGS_CHANGED,
      field: 'loss_reason_deleted',
      oldValue: target.name,
    })
  })
}
