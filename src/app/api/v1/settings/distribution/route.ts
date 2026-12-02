import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { errors } from '@/lib/errors'
import { deleteDistributionRule, listDistributionRules, upsertDistributionRule } from '@/modules/integrations/service'

const upsertSchema = z.object({
  sourceId: z.string().min(1, 'Укажите источник'),
  mode: z.enum(['ROUND_ROBIN', 'FIXED_USER', 'MANUAL']),
  fixedUserId: z.string().nullish(),
})

const deleteSchema = z.object({
  id: z.string().min(1),
})

// Правила распределения входящих лидов по источнику (ТЗ §14): приоритет над режимом организации
export const GET = defineRoute({ permission: ['settings', 'manage'] }, async ({ session }) => {
  return listDistributionRules(session.user)
})

export const POST = defineRoute({ permission: ['settings', 'manage'], body: upsertSchema }, async ({ session, body }) => {
  try {
    return await upsertDistributionRule(session.user, {
      sourceId: body.sourceId,
      mode: body.mode,
      fixedUserId: body.fixedUserId || null,
    })
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'SOURCE_NOT_FOUND') throw errors.badRequest('Источник не найден')
      if (error.message === 'FIXED_USER_REQUIRED') throw errors.badRequest('Укажите сотрудника для режима «На конкретного сотрудника»')
      if (error.message === 'USER_NOT_FOUND') throw errors.badRequest('Сотрудник не найден или заблокирован')
    }
    throw error
  }
})

export const DELETE = defineRoute({ permission: ['settings', 'manage'], body: deleteSchema }, async ({ session, body }) => {
  try {
    return await deleteDistributionRule(session.user, body.id)
  } catch {
    throw errors.notFound('Правило не найдено')
  }
})
