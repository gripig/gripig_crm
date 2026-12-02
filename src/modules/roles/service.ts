import { prisma, org } from '@/lib/db'
import { errors } from '@/lib/errors'
import { AuditAction, bumpAuthVersion, writeAudit } from '@/lib/audit'
import { clearPermissionsCache, isKnownPermission, PERMISSION_CATALOG } from '@/lib/permissions'
import type { SessionContext } from '@/lib/auth'

export interface RoleRow {
  module: string
  action: string
  allowed: boolean
  scope?: 'ALL' | 'DEPARTMENT' | 'OWN' | null
}

export interface RoleDto {
  id: string
  name: string
  description: string | null
  userCount: number
  createdAt: string
}

function roleDto(role: { id: string; name: string; description: string | null; createdAt: Date; users: unknown[] }): RoleDto {
  return {
    id: role.id,
    name: role.name,
    description: role.description,
    userCount: role.users.length,
    createdAt: role.createdAt.toISOString(),
  }
}

export async function listRoles(session: SessionContext): Promise<RoleDto[]> {
  const db = org(session.user.organizationId)
  const roles = await db.role.findMany({
    include: { users: { select: { userId: true } } },
    orderBy: { createdAt: 'asc' },
  })
  return roles.map(roleDto)
}

export async function getRole(session: SessionContext, id: string) {
  const db = org(session.user.organizationId)
  const role = await db.role.findFirst({
    where: { id },
    include: { permissions: true, users: { select: { userId: true } } },
  })
  if (!role) throw errors.notFound('Роль не найдена')
  return {
    role: roleDto(role),
    permissions: role.permissions.map((p) => ({
      module: p.module,
      action: p.action,
      allowed: p.allowed,
      scope: p.scope,
    })),
  }
}

export async function createRole(session: SessionContext, data: { name: string; description?: string | null }): Promise<RoleDto> {
  const organizationId = session.user.organizationId
  const db = org(organizationId)
  const existing = await db.role.findFirst({ where: { name: data.name } })
  if (existing) throw errors.conflict('Роль с таким названием уже существует')

  const role = await prisma.$transaction(async (tx) => {
    const created = await tx.role.create({
      data: { name: data.name, description: data.description ?? null, organizationId },
      include: { users: { select: { userId: true } } },
    })
    await writeAudit(tx, {
      organizationId,
      actorUserId: session.user.id,
      action: AuditAction.ROLE_CREATED,
      entityId: created.id,
      newValue: data.name,
    })
    await bumpAuthVersion(tx, organizationId)
    return created
  })
  clearPermissionsCache()
  return roleDto(role)
}

export async function updateRole(
  session: SessionContext,
  id: string,
  data: { name?: string; description?: string | null },
): Promise<RoleDto> {
  const organizationId = session.user.organizationId
  const db = org(organizationId)
  const role = await db.role.findFirst({ where: { id }, include: { users: { select: { userId: true } } } })
  if (!role) throw errors.notFound('Роль не найдена')

  if (data.name && data.name !== role.name) {
    const existing = await db.role.findFirst({ where: { name: data.name } })
    if (existing) throw errors.conflict('Роль с таким названием уже существует')
  }

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.role.update({
      where: { id: role.id, organizationId },
      data: { name: data.name ?? role.name, description: data.description === undefined ? role.description : data.description },
      include: { users: { select: { userId: true } } },
    })
    await writeAudit(tx, {
      organizationId,
      actorUserId: session.user.id,
      action: AuditAction.ROLE_UPDATED,
      entityId: role.id,
      newValue: result.name,
    })
    await bumpAuthVersion(tx, organizationId)
    return result
  })
  clearPermissionsCache()
  return roleDto(updated)
}

export async function deleteRole(session: SessionContext, id: string): Promise<void> {
  const organizationId = session.user.organizationId
  const db = org(organizationId)
  const role = await db.role.findFirst({ where: { id }, include: { users: true } })
  if (!role) throw errors.notFound('Роль не найдена')
  if (role.users.length > 0) {
    throw errors.conflict('Роль назначена пользователям. Сначала снимите её со всех пользователей')
  }

  await prisma.$transaction(async (tx) => {
    await tx.role.delete({ where: { id: role.id, organizationId } })
    await writeAudit(tx, {
      organizationId,
      actorUserId: session.user.id,
      action: AuditAction.ROLE_DELETED,
      entityId: role.id,
      oldValue: role.name,
    })
    await bumpAuthVersion(tx, organizationId)
  })
  clearPermissionsCache()
}

export async function setRolePermissions(session: SessionContext, id: string, rows: RoleRow[]): Promise<void> {
  const organizationId = session.user.organizationId
  const db = org(organizationId)
  const role = await db.role.findFirst({ where: { id } })
  if (!role) throw errors.notFound('Роль не найдена')

  for (const row of rows) {
    if (!isKnownPermission(row.module, row.action)) {
      throw errors.badRequest(`Неизвестное право: ${row.module}.${row.action}`)
    }
    if (row.scope && !['ALL', 'DEPARTMENT', 'OWN'].includes(row.scope)) {
      throw errors.badRequest('Недопустимая область видимости')
    }
  }

  // Дедупликация по (module, action) — последняя строка побеждает
  const seen = new Set<string>()
  const uniqueRows = [...rows].reverse().filter((row) => {
    const key = `${row.module}:${row.action}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }).reverse()

  await prisma.$transaction(async (tx) => {
    await tx.rolePermission.deleteMany({ where: { roleId: role.id } })
    if (uniqueRows.length) {
      await tx.rolePermission.createMany({
        data: uniqueRows.map((r) => ({
          roleId: role.id,
          module: r.module,
          action: r.action,
          allowed: r.allowed,
          scope: r.scope ?? null,
        })),
      })
    }
    await writeAudit(tx, {
      organizationId,
      actorUserId: session.user.id,
      action: AuditAction.PERMISSION_CHANGED,
      entityId: role.id,
      field: 'role_permissions',
      newValue: role.name,
    })
    await bumpAuthVersion(tx, organizationId)
  })
  clearPermissionsCache()
}

export function permissionCatalog() {
  return PERMISSION_CATALOG
}
