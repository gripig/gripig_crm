import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { closeDeal } from '@/modules/deals/service'

const closeSchema = z.object({
  result: z.enum(['WON', 'LOST']),
  lossReasonId: z.string().nullish(),
  comment: z.string().trim().max(2000).nullish().or(z.literal('')),
})

// Закрытие сделки: успех или проигрыш с причиной (ТЗ §9)
export const POST = defineRoute({ permission: ['deals', 'update'], body: closeSchema }, async ({ session, params, body, scope }) => {
  return closeDeal(session.user, scope, params.id, body)
})
