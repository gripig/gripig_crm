import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { bulkUpdateDeals } from '@/modules/deals/service'

const bulkSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, 'Не выбрано ни одной сделки').max(100),
  responsibleId: z.string().uuid('Некорректный ответственный').optional(),
  stageId: z.string().optional(),
}).refine((data) => data.responsibleId || data.stageId, {
  message: 'Укажите нового ответственного или этап',
})

// Массовые операции над сделками (ТЗ §9): право deals:bulk
export const PATCH = defineRoute({ permission: ['deals', 'bulk'], body: bulkSchema }, async ({ session, body, scope }) => {
  return bulkUpdateDeals(session.user, scope, body)
})
