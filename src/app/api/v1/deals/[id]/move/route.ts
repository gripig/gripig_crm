import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { moveDeal } from '@/modules/deals/service'

const moveSchema = z.object({
  stageId: z.string().min(1, 'Укажите целевой этап'),
})

// Перемещение сделки между этапами той же воронки (ТЗ §9, drag-and-drop)
export const POST = defineRoute({ permission: ['deals', 'update'], body: moveSchema }, async ({ session, params, body, scope }) => {
  return moveDeal(session.user, scope, params.id, body.stageId)
})
