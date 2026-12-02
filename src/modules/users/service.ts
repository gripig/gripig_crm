import type { Prisma, User } from '@prisma/client'
import { prisma, org } from '@/lib/db'
import { errors } from '@/lib/errors'
import { generatePassword, hashPassword, revokeAllSessions } from '@/lib/auth'
import { AuditAction, bumpAuthVersion, writeAudit, type Tx } from '@/lib/audit'
import { clearPermissionsCache, isKnownPermission } from '@/lib/permissions'
import { normalizePhone } from '@/lib/phone'
import type { SessionContext } from '@/lib/auth'

type Actor = Pick<User, 'id' | 'organizationId' | 'isSuperAdmin' | 'firstName' | 'lastName'>

type UserWithRelations = Prisma.UserGetPayload<{
  include: { roles: { include: { role: true } }; department: true }
}>

export interface UserDto {
  id: string
  email: string
  firstName: string
  lastName: string | null
  middleName: string | null
  phone: string | null
  isActive: boolean
  isSuperAdmin: boolean
  mustChangePassword: boolean
  departmentId: string | null
  departmentName: string | null
  roles: { id: string; name: string }[]
  lastLoginAt: string | null
  createdAt: string
}

export function userDto(user: UserWithRelations): UserDto {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    middleName: user.middleName,
    phone: user.phone,
    isActive: user.isActive,
    isSuperAdmin: user.isSuperAdmin,
    mustChangePassword: user.mustChangePassword,
    departmentId: user.departmentId,
    departmentName: user.department?.name ?? null,
    roles: user.roles.map((ur) => ({ id: ur.role.id, name: ur.role.name })),
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
  }
}

export function displayName(user: Pick<User, 'firstName' | 'lastName' | 'middleName'>): string {
  return [user.lastName, user.firstName, user.middleName].filter(Boolean).join(' ')
}

// ─── Список ───

export async function listUsers(
  session: SessionContext,
  options: { page: number; pageSize: number; q?: string },
): Promise<{ items: UserDto[]; total: number }> {
  const db = org(session.user.organizationId)
  const where: Prisma.UserWhereInput = options.q
    ? {
        OR: [
          { email: { contains: options.q, mode: 'insensitive' } },
          { firstName: { contains: options.q, mode: 'insensitive' } },
          { lastName: { contains: options.q, mode: 'insensitive' } },
          { middleName: { contains: options.q, mode: 'insensitive' } },
        ],
      }
    : {}
  const [rows, total] = await Promise.all([
    db.user.findMany({
      where,
      include: { roles: { include: { role: true } }, department: true },
      orderBy: [{ createdAt: 'desc' }],
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    }),
    db.user.count({ where }),
  ])
  return { items: rows.map(userDto), total }
}

// ─── Создание ───

export interface CreateUserData {
  email: string
  firstName: string
  lastName?: string | null
  middleName?: string | null
  phone?: string | null
  departmentId?: string | null
  roleIds?: string[]
  password?: string
}

export async function createUser(
  session: SessionContext,
  data: CreateUserData,
): Promise<{ user: UserDto; generatedPassword?: string }> {
  const organizationId = session.user.organizationId
  const db = org(organizationId)

  if (data.departmentId) {
    const department = await db.department.findFirst({ where: { id: data.departmentId } })
    if (!department) throw errors.badRequest('Указанный отдел не найден')
  }
  if (data.roleIds?.length) {
    const roles = await db.role.findMany({ where: { id: { in: data.roleIds } } })
    if (roles.length !== data.roleIds.length) throw errors.badRequest('Одна из указанных ролей не найдена')
  }

  const generated = data.password ? undefined : generatePassword()
  const password = data.password ?? generated!
  const user = await prisma.user.create({
    data: {
      organizationId,
      email: data.email,
      passwordHash: await hashPassword(password),
      firstName: data.firstName,
      lastName: data.lastName ?? null,
      middleName: data.middleName ?? null,
      phone: data.phone ?? null,
      departmentId: data.departmentId ?? null,
      roles: data.roleIds?.length ? { create: data.roleIds.map((roleId) => ({ roleId })) } : undefined,
    },
    include: { roles: { include: { role: true } }, department: true },
  })

  await prisma.$transaction(async (tx) => {
    await writeAudit(tx, {
      organizationId,
      actorUserId: session.user.id,
      action: AuditAction.USER_CREATED,
      entityId: user.id,
      newValue: displayName(user),
    })
    await bumpAuthVersion(tx, organizationId)
  })

  return { user: userDto(user), generatedPassword: generated }
}

// ─── Редактирование ───

export interface UpdateUserData {
  firstName?: string
  lastName?: string | null
  middleName?: string | null
  phone?: string | null
  departmentId?: string | null
}

function diffUserFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): { field: string; oldValue: string | null; newValue: string | null }[] {
  const changes: { field: string; oldValue: string | null; newValue: string | null }[] = []
  for (const key of Object.keys(after)) {
    const oldValue = before[key]
    const newValue = after[key]
    const a = oldValue == null ? '' : String(oldValue)
    const b = newValue == null ? '' : String(newValue)
    if (a !== b) changes.push({ field: key, oldValue: a || null, newValue: b || null })
  }
  return changes
}

export async function updateUser(session: SessionContext, id: string, data: UpdateUserData): Promise<UserDto> {
  const organizationId = session.user.organizationId
  const db = org(organizationId)
  const target = await db.user.findFirst({ where: { id }, include: { roles: { include: { role: true } }, department: true } })
  if (!target) throw errors.notFound('Пользователь не найден')
  if (data.departmentId) {
    const department = await db.department.findFirst({ where: { id: data.departmentId } })
    if (!department) throw errors.badRequest('Указанный отдел не найден')
  }

  const updated = await prisma.$transaction(async (tx) => {
    const before = {
      firstName: target.firstName,
      lastName: target.lastName,
      middleName: target.middleName,
      phone: target.phone,
      departmentId: target.departmentId,
    }
    const after = {
      firstName: data.firstName ?? target.firstName,
      lastName: data.lastName === undefined ? target.lastName : data.lastName,
      middleName: data.middleName === undefined ? target.middleName : data.middleName,
      phone: data.phone === undefined ? target.phone : data.phone,
      departmentId: data.departmentId === undefined ? target.departmentId : data.departmentId,
    }
    for (const change of diffUserFields(before, after)) {
      await writeAudit(tx, {
        organizationId,
        actorUserId: session.user.id,
        action: AuditAction.USER_UPDATED,
        entityId: target.id,
        field: change.field,
        oldValue: change.oldValue,
        newValue: change.newValue,
      })
    }
    return tx.user.update({
      where: { id: target.id, organizationId },
      data: {
        firstName: after.firstName,
        lastName: after.lastName,
        middleName: after.middleName,
        phone: after.phone ? normalizePhone(after.phone) ?? after.phone : null,
        departmentId: after.departmentId,
      },
      include: { roles: { include: { role: true } }, department: true },
    })
  })

  return userDto(updated)
}

// ─── Блокировка ───

async function activeSuperAdminCount(tx: Tx, organizationId: string): Promise<number> {
  return tx.user.count({ where: { organizationId, isSuperAdmin: true, isActive: true } })
}

export async function blockUser(session: SessionContext, id: string): Promise<void> {
  const organizationId = session.user.organizationId
  const db = org(organizationId)
  const target = await db.user.findFirst({ where: { id } })
  if (!target) throw errors.notFound('Пользователь не найден')
  if (target.id === session.user.id) throw errors.conflict('Нельзя заблокировать собственную учётную запись')

  await prisma.$transaction(async (tx) => {
    if (target.isSuperAdmin && target.isActive) {
      const count = await activeSuperAdminCount(tx, organizationId)
      if (count <= 1) throw errors.conflict('Нельзя заблокировать последнего активного суперадминистратора')
    }
    await tx.user.update({ where: { id: target.id, organizationId }, data: { isActive: false } })
    await tx.session.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } })
    await writeAudit(tx, {
      organizationId,
      actorUserId: session.user.id,
      action: AuditAction.USER_BLOCKED,
      entityId: target.id,
      newValue: target.email,
    })
    await bumpAuthVersion(tx, organizationId)
  })
  clearPermissionsCache(target.id)
}

export async function unblockUser(session: SessionContext, id: string): Promise<void> {
  const organizationId = session.user.organizationId
  const db = org(organizationId)
  const target = await db.user.findFirst({ where: { id } })
  if (!target) throw errors.notFound('Пользователь не найден')

  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: target.id, organizationId }, data: { isActive: true } })
    await writeAudit(tx, {
      organizationId,
      actorUserId: session.user.id,
      action: AuditAction.USER_UNBLOCKED,
      entityId: target.id,
      newValue: target.email,
    })
    await bumpAuthVersion(tx, organizationId)
  })
  clearPermissionsCache(target.id)
}

// ─── Сброс пароля ───

export async function resetUserPassword(
  session: SessionContext,
  id: string,
): Promise<{ newPassword: string; email: string }> {
  const organizationId = session.user.organizationId
  const db = org(organizationId)
  const target = await db.user.findFirst({ where: { id } })
  if (!target) throw errors.notFound('Пользователь не найден')

  const newPassword = generatePassword()
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: target.id, organizationId },
      data: { passwordHash: await hashPassword(newPassword), mustChangePassword: true },
    })
    await tx.session.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } })
    await writeAudit(tx, {
      organizationId,
      actorUserId: session.user.id,
      action: AuditAction.PASSWORD_RESET,
      entityId: target.id,
      newValue: target.email,
    })
    await bumpAuthVersion(tx, organizationId)
  })
  clearPermissionsCache(target.id)
  return { newPassword, email: target.email }
}

// ─── Роли пользователя ───

export async function setUserRoles(session: SessionContext, id: string, roleIds: string[]): Promise<UserDto> {
  const organizationId = session.user.organizationId
  const db = org(organizationId)
  const target = await db.user.findFirst({ where: { id }, include: { roles: { include: { role: true } }, department: true } })
  if (!target) throw errors.notFound('Пользователь не найден')

  if (roleIds.length) {
    const roles = await db.role.findMany({ where: { id: { in: roleIds } } })
    if (roles.length !== roleIds.length) throw errors.badRequest('Одна из указанных ролей не найдена')
  }

  await prisma.$transaction(async (tx) => {
    await tx.userRole.deleteMany({ where: { userId: target.id } })
    if (roleIds.length) {
      await tx.userRole.createMany({
        data: roleIds.map((roleId) => ({ userId: target.id, roleId })),
      })
    }
    await writeAudit(tx, {
      organizationId,
      actorUserId: session.user.id,
      action: AuditAction.PERMISSION_CHANGED,
      entityId: target.id,
      field: 'roles',
      oldValue: target.roles.map((ur) => ur.role.name).join(', ') || null,
      newValue: roleIds.length ? `${roleIds.length} ролей` : null,
    })
    await bumpAuthVersion(tx, organizationId)
  })
  clearPermissionsCache(target.id)

  const updated = await org(organizationId).user.findFirst({
    where: { id },
    include: { roles: { include: { role: true } }, department: true },
  })
  return userDto(updated!)
}

// ─── Индивидуальные разрешения ───

export interface PermissionOverride {
  module: string
  action: string
  state: 'ALLOW' | 'DENY'
  scope?: 'ALL' | 'DEPARTMENT' | 'OWN' | null
}

export async function setUserPermissions(
  session: SessionContext,
  id: string,
  overrides: PermissionOverride[],
): Promise<void> {
  const organizationId = session.user.organizationId
  const db = org(organizationId)
  const target = await db.user.findFirst({ where: { id } })
  if (!target) throw errors.notFound('Пользователь не найден')

  for (const override of overrides) {
    if (!isKnownPermission(override.module, override.action)) {
      throw errors.badRequest(`Неизвестное право: ${override.module}.${override.action}`)
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.userPermission.deleteMany({ where: { userId: target.id } })
    if (overrides.length) {
      await tx.userPermission.createMany({
        data: overrides.map((o) => ({
          userId: target.id,
          module: o.module,
          action: o.action,
          state: o.state,
          scope: o.scope ?? null,
        })),
      })
    }
    await writeAudit(tx, {
      organizationId,
      actorUserId: session.user.id,
      action: AuditAction.PERMISSION_CHANGED,
      entityId: target.id,
      field: 'individual_permissions',
      newValue: `${overrides.length} прав`,
    })
    await bumpAuthVersion(tx, organizationId)
  })
  clearPermissionsCache(target.id)
}

// ─── Сессии ───

export async function listActiveSessions(session: SessionContext, id: string) {
  const db = org(session.user.organizationId)
  const target = await db.user.findFirst({ where: { id } })
  if (!target) throw errors.notFound('Пользователь не найден')
  const sessions = await db.session.findMany({
    where: { userId: id, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
  })
  return sessions.map((s) => ({
    id: s.id,
    ip: s.ip,
    userAgent: s.userAgent,
    createdAt: s.createdAt.toISOString(),
    expiresAt: s.expiresAt.toISOString(),
    isCurrent: s.id === session.session.id,
  }))
}

export async function revokeUserSessions(session: SessionContext, id: string): Promise<{ revoked: number }> {
  const organizationId = session.user.organizationId
  const db = org(organizationId)
  const target = await db.user.findFirst({ where: { id } })
  if (!target) throw errors.notFound('Пользователь не найден')
  const revoked = await revokeAllSessions(target.id, target.id === session.user.id ? session.session.id : undefined)
  await prisma.$transaction(async (tx) => {
    await writeAudit(tx, {
      organizationId,
      actorUserId: session.user.id,
      action: AuditAction.PERMISSION_CHANGED,
      entityId: target.id,
      field: 'sessions_revoked',
      newValue: String(revoked),
    })
  })
  return { revoked }
}
