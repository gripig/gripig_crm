import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { getCalendar } from '@/modules/activities/service'

const querySchema = z.object({
  view: z.enum(['day', 'week', 'month', 'list']),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Дата в формате YYYY-MM-DD'),
  responsibleId: z.string().optional(),
  typeId: z.string().optional(),
  includeCompleted: z.enum(['true', 'false']).optional(),
})

// Данные календаря (ТЗ §12: день/неделя/месяц/список) в часовом поясе организации
export const GET = defineRoute({ permission: ['calendar', 'view'] }, async ({ session, query }) => {
  const parsed = querySchema.parse(Object.fromEntries(query))
  return getCalendar(session.user, {
    view: parsed.view,
    date: parsed.date,
    responsibleId: parsed.responsibleId,
    typeId: parsed.typeId,
    includeCompleted: parsed.includeCompleted === 'true',
  })
})
