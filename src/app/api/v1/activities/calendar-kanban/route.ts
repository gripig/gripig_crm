import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { getCalendarKanban } from '@/modules/activities/service'

const querySchema = z.object({
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Дата в формате YYYY-MM-DD').optional(),
  days: z.coerce.number().int().min(1).max(14).optional(),
  responsibleId: z.string().optional(),
  typeId: z.string().optional(),
})

// Календарный Kanban (ТЗ §12.1): столбцы — календарные дни организации
export const GET = defineRoute({ permission: ['calendar', 'view'] }, async ({ session, query }) => {
  const parsed = querySchema.parse(Object.fromEntries(query))
  return getCalendarKanban(session.user, {
    start: parsed.start,
    days: parsed.days,
    responsibleId: parsed.responsibleId,
    typeId: parsed.typeId,
  })
})
