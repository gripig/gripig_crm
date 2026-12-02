import { org } from '@/lib/db'
import type { Notification } from '@prisma/client'

// ─── Уведомления (ТЗ §11, §12): напоминания о делах, опрос колокольчика раз в 60 с ───

export interface NotificationDto {
  id: string
  type: string
  title: string
  body: string | null
  entityType: string | null
  entityId: string | null
  readAt: string | null
  createdAt: string
}

export function notificationDto(n: Notification): NotificationDto {
  return {
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    entityType: n.entityType,
    entityId: n.entityId,
    readAt: n.readAt?.toISOString() ?? null,
    createdAt: n.createdAt.toISOString(),
  }
}

export interface ListNotificationsResult {
  items: NotificationDto[]
  unreadCount: number
}

const PAGE_SIZE = 50

export async function listNotifications(
  actor: { organizationId: string; id: string },
  options: { unreadOnly?: boolean; page?: number },
): Promise<ListNotificationsResult> {
  const db = org(actor.organizationId)
  const page = Math.max(options.page ?? 1, 1)

  const where = {
    userId: actor.id,
    ...(options.unreadOnly ? { readAt: null } : {}),
  }

  const [items, unreadCount] = await Promise.all([
    db.notification.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    db.notification.count({ where: { userId: actor.id, readAt: null } }),
  ])

  return { items: items.map(notificationDto), unreadCount }
}

export async function markNotificationRead(
  actor: { organizationId: string; id: string },
  id: string,
): Promise<NotificationDto> {
  const db = org(actor.organizationId)
  const target = await db.notification.findFirst({ where: { id, userId: actor.id } })
  if (!target) throw new Error('NOT_FOUND')
  if (target.readAt) return notificationDto(target)
  const updated = await db.notification.update({
    where: { id: target.id },
    data: { readAt: new Date() },
  })
  return notificationDto(updated)
}

export async function markAllNotificationsRead(
  actor: { organizationId: string; id: string },
): Promise<{ ok: true; updated: number }> {
  const db = org(actor.organizationId)
  const result = await db.notification.updateMany({
    where: { userId: actor.id, readAt: null },
    data: { readAt: new Date() },
  })
  return { ok: true, updated: result.count }
}
