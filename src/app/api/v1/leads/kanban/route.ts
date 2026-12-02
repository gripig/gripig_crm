import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { getKanbanBoard } from '@/modules/leads/service'

const querySchema = z.object({
  search: z.string().trim().max(200).optional(),
  responsibleId: z.string().optional(),
  sourceId: z.string().optional(),
  perColumn: z.coerce.number().int().min(5).max(100).optional(),
})

// Kanban-доска лидов (ТЗ §8.2): колонки по статусам, карточки с серверными фильтрами
export const GET = defineRoute({ permission: ['leads', 'view'] }, async ({ session, query }) => {
  const parsed = querySchema.parse(Object.fromEntries(query))
  return getKanbanBoard(session.user, {
    search: parsed.search,
    responsibleId: parsed.responsibleId,
    sourceId: parsed.sourceId,
    perColumn: parsed.perColumn,
  })
})
