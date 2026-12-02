import { z } from 'zod'
import { org } from '@/lib/db'
import { defineRoute } from '@/lib/api'
import { errors } from '@/lib/errors'
import { assertRecordVisible, requirePermission } from '@/lib/permissions'

const querySchema = z.object({
  entityType: z.enum(['LEAD', 'DEAL', 'CONTACT', 'COMPANY']),
  entityId: z.string().min(1),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
})

const ENTITY_MODULE = {
  LEAD: 'leads',
  DEAL: 'deals',
  CONTACT: 'contacts',
  COMPANY: 'companies',
} as const

// История изменений карточки — чтение журнала аудита по сущности (ТЗ §15)
export const GET = defineRoute({ auth: true }, async ({ session, query }) => {
  const parsed = querySchema.parse(Object.fromEntries(query))
  // Просмотр истории требует права просмотра соответствующего модуля
  const scope = await requirePermission(session.user, ENTITY_MODULE[parsed.entityType], 'view')

  const db = org(session.user.organizationId)
  // Проверяем, что запись существует и доступна по области видимости
  const record = await (async () => {
    switch (parsed.entityType) {
      case 'CONTACT':
        return db.contact.findFirst({ where: { id: parsed.entityId } })
      case 'COMPANY':
        return db.company.findFirst({ where: { id: parsed.entityId } })
      case 'LEAD':
        return db.lead.findFirst({ where: { id: parsed.entityId } })
      case 'DEAL':
        return db.deal.findFirst({ where: { id: parsed.entityId } })
    }
  })()
  if (!record) throw errors.notFound('Запись не найдена')
  await assertRecordVisible(session.user, scope, record)

  const where = { entityType: parsed.entityType, entityId: parsed.entityId }
  const [items, total] = await Promise.all([
    db.auditLog.findMany({
      where,
      include: { actor: { select: { firstName: true, lastName: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (parsed.page - 1) * parsed.pageSize,
      take: parsed.pageSize,
    }),
    db.auditLog.count({ where }),
  ])

  return {
    items: items.map((entry) => ({
      id: entry.id,
      action: entry.action,
      field: entry.field,
      oldValue: entry.oldValue,
      newValue: entry.newValue,
      actorName: entry.actor ? [entry.actor.lastName, entry.actor.firstName].filter(Boolean).join(' ') : 'Система',
      createdAt: entry.createdAt.toISOString(),
    })),
    total,
    page: parsed.page,
    pageSize: parsed.pageSize,
  }
})
