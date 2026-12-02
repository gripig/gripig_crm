import type { LeadStatusKind } from '@prisma/client'
import { prisma, org } from '@/lib/db'
import { errors } from '@/lib/errors'
import { AuditAction, writeAudit } from '@/lib/audit'
import type { SessionContext } from '@/lib/auth'

// ─── Управление статусами лидов (ТЗ §8.2: этапы настраиваются суперадминистратором) ───

type Actor = SessionContext['user']

export interface LeadStatusDto {
  id: string
  name: string
  color: string
  kind: LeadStatusKind
  isInitial: boolean
  sortOrder: number
  leadsCount: number
}

export async function listLeadStatuses(organizationId: string): Promise<LeadStatusDto[]> {
  const db = org(organizationId)
  const statuses = await db.leadStatus.findMany({
    orderBy: { sortOrder: 'asc' },
    include: { _count: { select: { leads: { where: { deletedAt: null } } } } },
  })
  return statuses.map((s) => ({
    id: s.id,
    name: s.name,
    color: s.color,
    kind: s.kind,
    isInitial: s.isInitial,
    sortOrder: s.sortOrder,
    leadsCount: s._count.leads,
  }))
}

/** Первичный статус для новых лидов. */
export async function initialLeadStatus(organizationId: string) {
  const db = org(organizationId)
  const initial = await db.leadStatus.findFirst({
    where: { organizationId, isInitial: true },
    orderBy: { sortOrder: 'asc' },
  })
  if (initial) return initial
  const first = await db.leadStatus.findFirst({ orderBy: { sortOrder: 'asc' } })
  if (!first) throw errors.badRequest('Не настроено ни одного статуса лидов')
  return first
}

/** Первый статус с заданным kind — используется при конвертации (CONVERTED) и закрытии. */
export async function firstStatusOfKind(organizationId: string, kind: LeadStatusKind) {
  const db = org(organizationId)
  const status = await db.leadStatus.findFirst({
    where: { organizationId, kind },
    orderBy: { sortOrder: 'asc' },
  })
  if (!status) throw errors.badRequest(`Не настроен статус с типом «${kind}»`)
  return status
}

export interface LeadStatusData {
  name: string
  color?: string
  kind?: LeadStatusKind
  isInitial?: boolean
}

export async function createLeadStatus(actor: Actor, data: LeadStatusData): Promise<LeadStatusDto> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const name = data.name.trim()
  if (!name) throw errors.badRequest('Укажите название статуса')

  const existing = await db.leadStatus.findFirst({ where: { name } })
  if (existing) throw errors.conflict(`Статус «${name}» уже существует`)

  const maxOrder = await db.leadStatus.aggregate({ _max: { sortOrder: true } })
  const status = await prisma.$transaction(async (tx) => {
    const created = await tx.leadStatus.create({
      data: {
        organizationId,
        name,
        color: data.color || '#94a3b8',
        kind: data.kind || 'OPEN',
        isInitial: data.isInitial ?? false,
        sortOrder: (maxOrder._max.sortOrder ?? 0) + 1,
      },
    })
    // Единственный первичный статус
    if (created.isInitial) {
      await tx.leadStatus.updateMany({
        where: { organizationId, isInitial: true, id: { not: created.id } },
        data: { isInitial: false },
      })
    }
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.SETTINGS_CHANGED,
      field: 'lead_status_created',
      newValue: name,
    })
    return created
  })
  return { ...toDto(status), leadsCount: 0 }
}

function toDto(status: { id: string; name: string; color: string; kind: LeadStatusKind; isInitial: boolean; sortOrder: number }): LeadStatusDto {
  return {
    id: status.id,
    name: status.name,
    color: status.color,
    kind: status.kind,
    isInitial: status.isInitial,
    sortOrder: status.sortOrder,
    leadsCount: 0,
  }
}

export async function updateLeadStatus(actor: Actor, id: string, data: Partial<LeadStatusData>): Promise<LeadStatusDto> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const target = await db.leadStatus.findFirst({ where: { id } })
  if (!target) throw errors.notFound('Статус не найден')

  if (data.name && data.name.trim() !== target.name) {
    const existing = await db.leadStatus.findFirst({ where: { name: data.name.trim(), id: { not: id } } })
    if (existing) throw errors.conflict(`Статус «${data.name.trim()}» уже существует`)
  }

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.leadStatus.update({
      where: { id, organizationId },
      data: {
        name: data.name?.trim() || undefined,
        color: data.color || undefined,
        kind: data.kind || undefined,
        isInitial: data.isInitial ?? undefined,
      },
    })
    if (result.isInitial) {
      await tx.leadStatus.updateMany({
        where: { organizationId, isInitial: true, id: { not: result.id } },
        data: { isInitial: false },
      })
    }
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.SETTINGS_CHANGED,
      entityId: id,
      field: 'lead_status_updated',
      oldValue: target.name,
      newValue: result.name,
    })
    return result
  })

  const count = await db.lead.count({ where: { statusId: id, deletedAt: null } })
  return { ...toDto(updated), leadsCount: count }
}

export async function deleteLeadStatus(actor: Actor, id: string): Promise<void> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const target = await db.leadStatus.findFirst({ where: { id } })
  if (!target) throw errors.notFound('Статус не найден')

  const leadsCount = await db.lead.count({ where: { statusId: id, deletedAt: null } })
  if (leadsCount > 0) {
    throw errors.conflict(`В статусе «${target.name}» ${leadsCount} лид(ов). Перенесите их в другой статус перед удалением`)
  }
  const total = await db.leadStatus.count({ where: { organizationId } })
  if (total <= 1) throw errors.badRequest('Нельзя удалить последний статус')

  await prisma.$transaction(async (tx) => {
    await tx.leadStatus.delete({ where: { id, organizationId } })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.SETTINGS_CHANGED,
      field: 'lead_status_deleted',
      oldValue: target.name,
    })
  })
}

export async function reorderLeadStatuses(actor: Actor, ids: string[]): Promise<void> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const statuses = await db.leadStatus.findMany({ select: { id: true } })
  const known = new Set(statuses.map((s) => s.id))
  if (ids.length !== statuses.length || !ids.every((id) => known.has(id))) {
    throw errors.badRequest('Список статусов неполный или содержит неизвестные статусы')
  }
  await prisma.$transaction(async (tx) => {
    for (let i = 0; i < ids.length; i++) {
      await tx.leadStatus.update({ where: { id: ids[i], organizationId }, data: { sortOrder: i + 1 } })
    }
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.SETTINGS_CHANGED,
      field: 'lead_statuses_reordered',
      newValue: ids.join(','),
    })
  })
}
