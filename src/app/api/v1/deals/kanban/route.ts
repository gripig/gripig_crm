import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { getDealsKanban } from '@/modules/deals/service'

const querySchema = z.object({
  pipelineId: z.string().optional(),
  search: z.string().trim().max(200).optional(),
  responsibleId: z.string().optional(),
  perColumn: z.coerce.number().int().min(5).max(100).optional(),
})

// Kanban-доска сделок (ТЗ §9): колонки по этапам воронки
export const GET = defineRoute({ permission: ['deals', 'view'] }, async ({ session, query }) => {
  const parsed = querySchema.parse(Object.fromEntries(query))
  return getDealsKanban(session.user, {
    pipelineId: parsed.pipelineId,
    search: parsed.search,
    responsibleId: parsed.responsibleId,
    perColumn: parsed.perColumn,
  })
})
