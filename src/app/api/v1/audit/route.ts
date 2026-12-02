import { z } from 'zod'
import { org } from '@/lib/db'
import { defineRoute } from '@/lib/api'

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
  entityType: z.enum(['LEAD', 'DEAL', 'CONTACT', 'COMPANY']).optional(),
  entityId: z.string().optional(),
  action: z.string().max(100).optional(),
})

// Журнал аудита доступен только для чтения (ТЗ §15: обычным пользователям запрещено изменять/удалять записи)
export const GET = defineRoute({ permission: ['settings', 'manage'] }, async ({ session, query }) => {
  const { page, pageSize, entityType, entityId, action } = querySchema.parse(Object.fromEntries(query))
  const db = org(session.user.organizationId)
  const where = {
    ...(entityType ? { entityType } : {}),
    ...(entityId ? { entityId } : {}),
    ...(action ? { action } : {}),
  }
  const [items, total] = await Promise.all([
    db.auditLog.findMany({
      where,
      include: { actor: { select: { firstName: true, lastName: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.auditLog.count({ where }),
  ])
  return {
    items: items.map((log) => ({
      id: log.id,
      action: log.action,
      entityType: log.entityType,
      entityId: log.entityId,
      field: log.field,
      oldValue: log.oldValue,
      newValue: log.newValue,
      ip: log.ip,
      createdAt: log.createdAt.toISOString(),
      actor: log.actor
        ? [log.actor.lastName, log.actor.firstName].filter(Boolean).join(' ') || log.actor.email
        : null,
    })),
    total,
  }
})
