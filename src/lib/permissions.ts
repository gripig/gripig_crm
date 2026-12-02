import type { Scope } from '@prisma/client'
import { prisma } from './db'
import { errors } from './errors'

// ─── Каталог прав (ТЗ §13.3): 9 модулей × действия ───

const BUSINESS_ACTIONS = ['view', 'create', 'update', 'delete', 'import', 'export', 'bulk', 'reassign'] as const

export type ActionCode = (typeof BUSINESS_ACTIONS)[number] | 'manage'
export type ModuleCode =
  | 'contacts'
  | 'companies'
  | 'leads'
  | 'deals'
  | 'pipelines'
  | 'calendar'
  | 'activities'
  | 'users'
  | 'settings'

export const PERMISSION_CATALOG: { module: ModuleCode; label: string; actions: readonly string[] }[] = [
  { module: 'contacts', label: 'Контакты', actions: BUSINESS_ACTIONS },
  { module: 'companies', label: 'Компании', actions: BUSINESS_ACTIONS },
  { module: 'leads', label: 'Лиды', actions: BUSINESS_ACTIONS },
  { module: 'deals', label: 'Сделки', actions: BUSINESS_ACTIONS },
  { module: 'activities', label: 'Дела и задачи', actions: BUSINESS_ACTIONS },
  { module: 'calendar', label: 'Календарь', actions: ['view'] },
  { module: 'pipelines', label: 'Воронки', actions: ['view', 'manage'] },
  { module: 'users', label: 'Пользователи', actions: ['view', 'manage'] },
  { module: 'settings', label: 'Системные настройки', actions: ['view', 'manage'] },
]

export const MODULE_LABELS: Record<ModuleCode, string> = Object.fromEntries(
  PERMISSION_CATALOG.map((entry) => [entry.module, entry.label]),
) as Record<ModuleCode, string>

export const ACTION_LABELS: Record<string, string> = {
  view: 'Просмотр',
  create: 'Создание',
  update: 'Редактирование',
  delete: 'Удаление',
  import: 'Импорт',
  export: 'Экспорт',
  bulk: 'Массовые операции',
  reassign: 'Смена ответственного',
  manage: 'Управление',
}

export const SCOPE_LABELS: Record<Scope, string> = {
  ALL: 'Все записи',
  DEPARTMENT: 'Подразделение',
  OWN: 'Только свои',
}

export function isKnownPermission(module: string, action: string): boolean {
  return PERMISSION_CATALOG.some((entry) => entry.module === module && entry.actions.includes(action))
}

// ─── Эффективные права ───

export interface Grant {
  allowed: boolean
  scope: Scope | null
}

export type PermissionSet = {
  isSuperAdmin: boolean
  /** key: `${module}:${action}` */
  grants: Map<string, Grant>
}

type CachedPermissions = { version: number; set: PermissionSet }

const permissionCache = new Map<string, CachedPermissions>()

export function clearPermissionsCache(userId?: string): void {
  if (userId) permissionCache.delete(userId)
  else permissionCache.clear()
}

const WIDEST: Record<Scope, number> = { OWN: 0, DEPARTMENT: 1, ALL: 2 }

export async function getPermissions(organizationId: string, userId: string): Promise<PermissionSet> {
  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { authVersion: true },
  })
  if (!organization) throw errors.unauthorized('Организация не найдена')

  const cached = permissionCache.get(userId)
  if (cached && cached.version === organization.authVersion) return cached.set

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      roles: { include: { role: { include: { permissions: true } } } },
      permissions: true,
    },
  })
  if (!user) throw errors.unauthorized('Пользователь не найден')

  const set: PermissionSet = { isSuperAdmin: user.isSuperAdmin, grants: new Map() }

  if (!user.isSuperAdmin) {
    // 1. Role permissions (union; scope = the widest granted)
    for (const userRole of user.roles) {
      for (const rp of userRole.role.permissions) {
        if (!rp.allowed) continue
        const key = `${rp.module}:${rp.action}`
        const existing = set.grants.get(key)
        const scope = rp.scope
        const scopeRank = scope ? WIDEST[scope] : -1
        if (!existing || !existing.allowed) {
          set.grants.set(key, { allowed: true, scope })
        } else if (scope && (!existing.scope || WIDEST[scope] > WIDEST[existing.scope])) {
          existing.scope = scope
        }
      }
    }
    // 2. Individual overrides: explicit DENY wins over everything, ALLOW wins with optional scope
    for (const up of user.permissions) {
      const key = `${up.module}:${up.action}`
      if (up.state === 'DENY') {
        set.grants.delete(key)
      } else {
        const existing = set.grants.get(key)
        set.grants.set(key, {
          allowed: true,
          scope: up.scope ?? existing?.scope ?? null,
        })
      }
    }
  }

  permissionCache.set(userId, { version: organization.authVersion, set })
  return set
}

/**
 * Checks the permission and returns the data scope for the module.
 * Throws 403 when the action is not allowed.
 */
export async function requirePermission(
  user: { id: string; organizationId: string; isSuperAdmin: boolean },
  module: ModuleCode,
  action: ActionCode,
): Promise<Scope | null> {
  const set = await getPermissions(user.organizationId, user.id)
  if (set.isSuperAdmin) return 'ALL'
  const grant = set.grants.get(`${module}:${action}`)
  if (!grant || !grant.allowed) throw errors.forbidden()
  return grant.scope
}

/** Data visibility scope for a module (ТЗ §13.4). Defaults to OWN. */
export async function scopeFor(
  user: { id: string; organizationId: string; isSuperAdmin: boolean },
  module: ModuleCode,
): Promise<Scope> {
  const set = await getPermissions(user.organizationId, user.id)
  if (set.isSuperAdmin) return 'ALL'
  const grant = set.grants.get(`${module}:view`)
  return grant?.scope ?? 'OWN'
}

/**
 * Responsible filter for a data scope (ТЗ §13.4): undefined = no filter (ALL),
 * string = exactly this user (OWN), string[] = department subtree (DEPARTMENT).
 */
export async function responsibleFilter(
  user: { id: string; organizationId: string; departmentId: string | null },
  scope: Scope | null,
): Promise<string[] | string | undefined> {
  if (scope === null || scope === 'ALL') return undefined
  if (scope === 'OWN') return user.id
  if (!user.departmentId) return user.id
  return departmentUserIds(user.organizationId, user.departmentId)
}

/**
 * Record-level scope enforcement for a single business record.
 * `scope === null` (superadmin / unrestricted override) skips the check.
 */
export async function assertRecordVisible(
  user: { id: string; organizationId: string; departmentId: string | null },
  scope: Scope | null,
  record: { responsibleId: string | null },
): Promise<void> {
  if (scope === null) return
  const filter = await responsibleFilter(user, scope)
  if (filter === undefined) return
  if (typeof filter === 'string') {
    if (record.responsibleId !== filter) {
      throw errors.forbidden('Запись принадлежит другому сотруднику и недоступна в рамках ваших прав')
    }
  } else if (record.responsibleId === null || !filter.includes(record.responsibleId)) {
    throw errors.forbidden('Запись принадлежит другому подразделению и недоступна в рамках ваших прав')
  }
}

/** User ids of the department (including child departments) — for the DEPARTMENT scope. */
export async function departmentUserIds(organizationId: string, departmentId: string): Promise<string[]> {
  const departments = await prisma.department.findMany({
    where: { organizationId },
    select: { id: true, parentId: true },
  })
  const subtree = new Set<string>([departmentId])
  let grew = true
  while (grew) {
    grew = false
    for (const dept of departments) {
      if (dept.parentId && subtree.has(dept.parentId) && !subtree.has(dept.id)) {
        subtree.add(dept.id)
        grew = true
      }
    }
  }
  const users = await prisma.user.findMany({
    where: { organizationId, departmentId: { in: [...subtree] } },
    select: { id: true },
  })
  return users.map((u) => u.id)
}

/** Server-side permission snapshot for the UI (menu visibility only — checks stay on the server). */
export function grantsForUi(set: PermissionSet): Record<string, string | true> {
  if (set.isSuperAdmin) return { __superadmin: true as const }
  const out: Record<string, string | true> = {}
  for (const [key, grant] of set.grants) {
    if (grant.allowed) out[key] = grant.scope ?? 'OWN'
  }
  return out
}
