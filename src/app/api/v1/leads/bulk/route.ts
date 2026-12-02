import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { bulkUpdateLeads } from '@/modules/leads/service'

const bulkSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, 'Не выбрано ни одного лида').max(100),
  responsibleId: z.string().uuid('Некорректный ответственный').optional(),
  statusId: z.string().optional(),
}).refine((data) => data.responsibleId || data.statusId, {
  message: 'Укажите нового ответственного или статус',
})

// Массовые операции над лидами (ТЗ §8.2): право leads:bulk
export const PATCH = defineRoute({ permission: ['leads', 'bulk'], body: bulkSchema }, async ({ session, body, scope }) => {
  return bulkUpdateLeads(session.user, scope, body)
})
