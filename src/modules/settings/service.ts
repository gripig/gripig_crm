import { prisma, org } from '@/lib/db'
import { errors } from '@/lib/errors'
import { AuditAction, writeAudit } from '@/lib/audit'
import type { SessionContext } from '@/lib/auth'

// ─── Настройки организации ───

const CURRENCIES = ['RUB', 'USD', 'EUR', 'KZT', 'UAH', 'BYN', 'CNY', 'GBP']

export function supportedTimezones(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone')
  } catch {
    return ['Asia/Yekaterinburg', 'Europe/Moscow', 'UTC']
  }
}

export function organizationDto(o: { id: string; name: string; timezone: string; locale: string; currencyDefault: string; leadDistributionMode: string; defaultResponsibleId: string | null; defaultResponsible?: { firstName: string; lastName: string | null; middleName: string | null } | null; createdAt: Date }) {
  return {
    id: o.id,
    name: o.name,
    timezone: o.timezone,
    locale: o.locale,
    currencyDefault: o.currencyDefault,
    leadDistributionMode: o.leadDistributionMode,
    defaultResponsibleId: o.defaultResponsibleId,
    defaultResponsibleName: o.defaultResponsible
      ? [o.defaultResponsible.lastName, o.defaultResponsible.firstName, o.defaultResponsible.middleName].filter(Boolean).join(' ')
      : null,
    createdAt: o.createdAt.toISOString(),
  }
}

export async function getOrganization(session: SessionContext) {
  const db = org(session.user.organizationId)
  const organization = await db.organization.findUnique({
    where: { id: session.user.organizationId },
    include: { defaultResponsible: { select: { firstName: true, lastName: true, middleName: true } } },
  })
  if (!organization) throw errors.notFound('Организация не найдена')
  return organizationDto(organization)
}

export async function updateOrganization(
  session: SessionContext,
  data: { name?: string; timezone?: string; currencyDefault?: string; leadDistributionMode?: 'ROUND_ROBIN' | 'FIXED_USER' | 'MANUAL'; defaultResponsibleId?: string | null },
) {
  const organizationId = session.user.organizationId
  if (data.timezone && !supportedTimezones().includes(data.timezone)) {
    throw errors.badRequest('Недопустимый часовой пояс')
  }
  if (data.currencyDefault && !CURRENCIES.includes(data.currencyDefault)) {
    throw errors.badRequest('Недопустимая валюта')
  }

  const updated = await prisma.$transaction(async (tx) => {
    const before = await tx.organization.findUnique({ where: { id: organizationId } })
    if (!before) throw errors.notFound('Организация не найдена')

    if (data.leadDistributionMode === 'FIXED_USER' && data.defaultResponsibleId) {
      const user = await tx.user.findFirst({ where: { id: data.defaultResponsibleId, isActive: true } })
      if (!user) throw errors.badRequest('Сотрудник по умолчанию не найден или заблокирован')
    }

    const result = await tx.organization.update({
      where: { id: organizationId },
      data: {
        name: data.name ?? before.name,
        timezone: data.timezone ?? before.timezone,
        currencyDefault: data.currencyDefault ?? before.currencyDefault,
        leadDistributionMode: data.leadDistributionMode ?? before.leadDistributionMode,
        defaultResponsibleId:
          data.defaultResponsibleId !== undefined ? data.defaultResponsibleId : before.defaultResponsibleId,
      },
      include: { defaultResponsible: { select: { firstName: true, lastName: true, middleName: true } } },
    })
    for (const field of ['name', 'timezone', 'currencyDefault', 'leadDistributionMode', 'defaultResponsibleId'] as const) {
      const oldValue = String(before[field] ?? '')
      const newValue = String(result[field] ?? '')
      if (oldValue !== newValue) {
        await writeAudit(tx, {
          organizationId,
          actorUserId: session.user.id,
          action: AuditAction.SETTINGS_CHANGED,
          field,
          oldValue,
          newValue,
        })
      }
    }
    return result
  })
  return organizationDto(updated)
}

// ─── Отделы ───

export interface DepartmentDto {
  id: string
  name: string
  parentId: string | null
  userCount: number
}

export async function listDepartments(session: SessionContext): Promise<DepartmentDto[]> {
  const db = org(session.user.organizationId)
  const departments = await db.department.findMany({
    include: { users: { select: { id: true } } },
    orderBy: { name: 'asc' },
  })
  return departments.map((d) => ({
    id: d.id,
    name: d.name,
    parentId: d.parentId,
    userCount: d.users.length,
  }))
}

export async function createDepartment(session: SessionContext, data: { name: string; parentId?: string | null }): Promise<DepartmentDto> {
  const organizationId = session.user.organizationId
  const db = org(organizationId)
  if (data.parentId) {
    const parent = await db.department.findFirst({ where: { id: data.parentId } })
    if (!parent) throw errors.badRequest('Указанный родительский отдел не найден')
  }
  const created = await db.department.create({
    data: { name: data.name, parentId: data.parentId ?? null, organizationId },
    include: { users: { select: { id: true } } },
  })
  await prisma.$transaction(async (tx) => {
    await writeAudit(tx, {
      organizationId,
      actorUserId: session.user.id,
      action: AuditAction.CREATED,
      entityId: created.id,
      newValue: created.name,
    })
  })
  return { id: created.id, name: created.name, parentId: created.parentId, userCount: created.users.length }
}

export async function updateDepartment(
  session: SessionContext,
  id: string,
  data: { name?: string; parentId?: string | null },
): Promise<DepartmentDto> {
  const organizationId = session.user.organizationId
  const db = org(organizationId)
  const department = await db.department.findFirst({ where: { id } })
  if (!department) throw errors.notFound('Отдел не найден')
  if (data.parentId) {
    if (data.parentId === id) throw errors.badRequest('Отдел не может быть родителем самого себя')
    const parent = await db.department.findFirst({ where: { id: data.parentId } })
    if (!parent) throw errors.badRequest('Указанный родительский отдел не найден')
    // Prevent cycles: parent must not be a descendant of the department
    const all = await db.department.findMany({ select: { id: true, parentId: true } })
    const subtree = new Set<string>([id])
    let grew = true
    while (grew) {
      grew = false
      for (const d of all) {
        if (d.parentId && subtree.has(d.parentId) && !subtree.has(d.id)) {
          subtree.add(d.id)
          grew = true
        }
      }
    }
    if (subtree.has(data.parentId)) throw errors.badRequest('Нельзя перенести отдел внутрь собственного подотдела')
  }
  const updated = await db.department.update({
    where: { id: department.id, organizationId },
    data: { name: data.name ?? department.name, parentId: data.parentId === undefined ? department.parentId : data.parentId },
    include: { users: { select: { id: true } } },
  })
  return { id: updated.id, name: updated.name, parentId: updated.parentId, userCount: updated.users.length }
}

export async function deleteDepartment(session: SessionContext, id: string): Promise<void> {
  const organizationId = session.user.organizationId
  const db = org(organizationId)
  const department = await db.department.findFirst({ where: { id }, include: { users: true, children: true } })
  if (!department) throw errors.notFound('Отдел не найден')
  if (department.users.length > 0) throw errors.conflict('В отделе есть сотрудники. Сначала переведите их в другой отдел')
  if (department.children.length > 0) throw errors.conflict('У отдела есть подотделы. Сначала перенесите их')
  await db.department.delete({ where: { id: department.id, organizationId } })
}
