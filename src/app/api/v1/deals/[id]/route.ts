import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { requirePermission } from '@/lib/permissions'
import { deleteDeal, getDealCard, updateDeal } from '@/modules/deals/service'

const updateSchema = z.object({
  title: z.string().trim().min(1, 'Укажите название сделки').max(200).optional(),
  amount: z.string().trim().max(20).nullish().or(z.literal('')),
  currency: z.string().trim().max(3).optional(),
  contactId: z.string().nullish(),
  companyId: z.string().nullish(),
  stageId: z.string().optional(),
  sourceId: z.string().nullish(),
  expectedCloseDate: z.string().trim().max(10).nullish().or(z.literal('')),
  comment: z.string().trim().max(2000).nullish().or(z.literal('')),
  responsibleId: z.string().uuid('Некорректный ответственный').optional(),
})

// Карточка сделки: основная информация + дела + история этапов (ТЗ §9)
export const GET = defineRoute({ permission: ['deals', 'view'] }, async ({ session, params, scope }) => {
  return getDealCard(session.user, scope, params.id)
})

export const PATCH = defineRoute({ permission: ['deals', 'update'], body: updateSchema }, async ({ session, params, body, scope }) => {
  if (body.responsibleId) {
    const { loadDeal } = await import('@/modules/deals/service')
    const target = await loadDeal(session.user, params.id)
    if (body.responsibleId !== target.responsibleId) {
      await requirePermission(session.user, 'deals', 'reassign')
    }
  }
  return updateDeal(session.user, scope, params.id, body)
})

export const DELETE = defineRoute({ permission: ['deals', 'delete'] }, async ({ session, params, scope }) => {
  const { deleteDeal } = await import('@/modules/deals/service')
  await deleteDeal(session.user, scope, params.id)
  return { ok: true }
})
