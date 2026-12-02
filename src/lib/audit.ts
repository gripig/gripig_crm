import { prisma } from './db'
import type { EntityType, Prisma } from '@prisma/client'

// Transaction client type used across services.
export type Tx = Prisma.TransactionClient

export const AuditAction = {
  CREATED: 'created',
  UPDATED: 'updated',
  DELETED: 'deleted',
  RESTORED: 'restored',
  MERGED: 'merged',
  STAGE_CHANGED: 'stage_changed',
  RESPONSIBLE_CHANGED: 'responsible_changed',
  STATUS_CHANGED: 'status_changed',
  CONVERTED: 'converted',
  DEAL_CLOSED: 'deal_closed',
  COMMENT_ADDED: 'comment_added',
  COMMENT_UPDATED: 'comment_updated',
  COMMENT_DELETED: 'comment_deleted',
  ACTIVITY_CREATED: 'activity_created',
  ACTIVITY_COMPLETED: 'activity_completed',
  ACTIVITY_CANCELED: 'activity_canceled',
  ACTIVITY_UPDATED: 'activity_updated',
  ACTIVITY_DELETED: 'activity_deleted',
  PERMISSION_CHANGED: 'permission_changed',
  ROLE_CREATED: 'role_created',
  ROLE_UPDATED: 'role_updated',
  ROLE_DELETED: 'role_deleted',
  USER_CREATED: 'user_created',
  USER_UPDATED: 'user_updated',
  USER_BLOCKED: 'user_blocked',
  USER_UNBLOCKED: 'user_unblocked',
  PASSWORD_RESET: 'password_reset',
  PASSWORD_CHANGED: 'password_changed',
  LOGGED_IN: 'logged_in',
  LOGIN_FAILED: 'login_failed',
  LOGGED_OUT: 'logged_out',
  IMPORT_EXECUTED: 'import_executed',
  API_LEAD_CREATED: 'api_lead_created',
  FILE_UPLOADED: 'file_uploaded',
  FILE_DELETED: 'file_deleted',
  SETTINGS_CHANGED: 'settings_changed',
  LOGGED_IN_AS_SYSTEM: 'system',
} as const

export type AuditActionType = (typeof AuditAction)[keyof typeof AuditAction]

export interface AuditEntry {
  organizationId: string
  actorUserId?: string | null
  action: AuditActionType | string
  entityType?: EntityType | null
  entityId?: string | null
  field?: string | null
  oldValue?: string | null
  newValue?: string | null
  ip?: string | null
}

/** Append-only audit write. Must be called inside the operation's transaction. */
export async function writeAudit(tx: Tx, entry: AuditEntry): Promise<void> {
  await tx.auditLog.create({
    data: {
      organizationId: entry.organizationId,
      actorUserId: entry.actorUserId ?? null,
      action: entry.action,
      entityType: entry.entityType ?? null,
      entityId: entry.entityId ?? null,
      field: entry.field ?? null,
      oldValue: entry.oldValue != null ? String(entry.oldValue).slice(0, 2000) : null,
      newValue: entry.newValue != null ? String(entry.newValue).slice(0, 2000) : null,
      ip: entry.ip ?? null,
    },
  })
}

/** Increments auth version — invalidates in-memory permission cache for the whole organization. */
export async function bumpAuthVersion(tx: Tx, organizationId: string): Promise<void> {
  await tx.organization.update({
    where: { id: organizationId },
    data: { authVersion: { increment: 1 } },
  })
}

/** Diffs two objects and returns changed fields with old/new values for audit records. */
export function diffFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  humanize?: { [field: string]: (value: unknown) => string | null },
): { field: string; oldValue: string | null; newValue: string | null }[] {
  const changes: { field: string; oldValue: string | null; newValue: string | null }[] = []
  for (const key of Object.keys(after)) {
    if (!(key in before)) continue
    const oldValue = before[key]
    const newValue = after[key]
    const a = oldValue == null ? '' : String(oldValue)
    const b = newValue == null ? '' : String(newValue)
    if (a !== b) {
      const render = humanize?.[key]
      changes.push({
        field: key,
        oldValue: render ? render(oldValue) : a || null,
        newValue: render ? render(newValue) : b || null,
      })
    }
  }
  return changes
}

/** Имена сотрудников по id — для читаемых записей аудита при смене ответственного. */
export async function responsibleNameMap(
  organizationId: string,
  ids: (string | null | undefined)[],
): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))] as string[]
  if (unique.length === 0) return new Map()
  const users = await prisma.user.findMany({
    where: { organizationId, id: { in: unique } },
    select: { id: true, firstName: true, lastName: true, middleName: true },
  })
  return new Map(
    users.map((u) => [u.id, [u.lastName, u.firstName, u.middleName].filter(Boolean).join(' ') || u.id]),
  )
}
