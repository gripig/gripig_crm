import { z } from 'zod'
import { org } from '@/lib/db'
import { defineRoute } from '@/lib/api'
import { errors } from '@/lib/errors'
import { assertRecordVisible, requirePermission } from '@/lib/permissions'
import { addComment, listComments } from '@/modules/comments/service'
import type { EntityType } from '@prisma/client'

const ENTITY_MODULE: Record<EntityType, 'leads' | 'deals' | 'contacts' | 'companies' | 'activities'> = {
  LEAD: 'leads',
  DEAL: 'deals',
  CONTACT: 'contacts',
  COMPANY: 'companies',
  ACTIVITY: 'activities',
}

async function findRecord(db: ReturnType<typeof org>, entityType: EntityType, entityId: string) {
  switch (entityType) {
    case 'LEAD':
      return db.lead.findFirst({ where: { id: entityId } })
    case 'DEAL':
      return db.deal.findFirst({ where: { id: entityId } })
    case 'CONTACT':
      return db.contact.findFirst({ where: { id: entityId } })
    case 'COMPANY':
      return db.company.findFirst({ where: { id: entityId } })
    case 'ACTIVITY':
      return db.activity.findFirst({ where: { id: entityId } })
  }
}

const querySchema = z.object({
  entityType: z.enum(['LEAD', 'DEAL', 'CONTACT', 'COMPANY']),
  entityId: z.string().min(1),
})

export const GET = defineRoute({ auth: true }, async ({ session, query }) => {
  const parsed = querySchema.parse(Object.fromEntries(query))
  const entityType = parsed.entityType as EntityType
  const scope = await requirePermission(session.user, ENTITY_MODULE[entityType], 'view')

  const db = org(session.user.organizationId)
  const record = await findRecord(db, entityType, parsed.entityId)
  if (!record) throw errors.notFound('Запись не найдена')
  await assertRecordVisible(session.user, scope, record)

  return { items: await listComments(session.user.organizationId, entityType, parsed.entityId) }
})

const createSchema = z.object({
  entityType: z.enum(['LEAD', 'DEAL', 'CONTACT', 'COMPANY']),
  entityId: z.string().min(1),
  body: z.string().trim().min(1, 'Введите текст комментария').max(5000),
})

export const POST = defineRoute({ auth: true, body: createSchema }, async ({ session, body }) => {
  const entityType = body.entityType as EntityType
  const scope = await requirePermission(session.user, ENTITY_MODULE[entityType], 'view')

  const db = org(session.user.organizationId)
  const record = await findRecord(db, entityType, body.entityId)
  if (!record) throw errors.notFound('Запись не найдена')
  await assertRecordVisible(session.user, scope, record)

  const comment = await addComment(session.user, entityType, body.entityId, body.body)
  return { comment }
})
