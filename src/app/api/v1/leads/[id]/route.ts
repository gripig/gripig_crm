import { z } from 'zod'
import { org } from '@/lib/db'
import { defineRoute } from '@/lib/api'
import { errors } from '@/lib/errors'
import { requirePermission } from '@/lib/permissions'
import { deleteLead, getLeadCard, updateLead } from '@/modules/leads/service'

const updateSchema = z.object({
  title: z.string().trim().min(1, 'Укажите название лида').max(200).optional(),
  clientName: z.string().trim().max(200).nullish(),
  phone: z.string().trim().max(50).nullish().or(z.literal('')),
  email: z.string().trim().max(200).nullish().or(z.literal('')),
  companyName: z.string().trim().max(200).nullish().or(z.literal('')),
  comment: z.string().trim().max(2000).nullish().or(z.literal('')),
  sourceId: z.string().nullish(),
  statusId: z.string().optional(),
  responsibleId: z.string().uuid('Некорректный ответственный').optional(),
})

// Карточка лида (ТЗ §8.3): основная информация + связанные сделки и дела
export const GET = defineRoute({ permission: ['leads', 'view'] }, async ({ session, params, scope }) => {
  return getLeadCard(session.user, scope, params.id)
})

export const PATCH = defineRoute({ permission: ['leads', 'update'], body: updateSchema }, async ({ session, params, body, scope }) => {
  // Смена ответственного требует права reassign (ТЗ §13.3)
  if (body.responsibleId) {
    const db = org(session.user.organizationId)
    const target = await db.lead.findFirst({ where: { id: params.id } })
    if (!target) throw errors.notFound('Лид не найден')
    if (body.responsibleId !== target.responsibleId) {
      await requirePermission(session.user, 'leads', 'reassign')
    }
  }
  return updateLead(session.user, scope, params.id, body)
})

export const DELETE = defineRoute({ permission: ['leads', 'delete'] }, async ({ session, params, scope }) => {
  await deleteLead(session.user, scope, params.id)
  return { ok: true }
})
