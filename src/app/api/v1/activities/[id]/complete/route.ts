import { defineRoute } from '@/lib/api'
import { completeActivity } from '@/modules/activities/service'

// Завершение дела (ТЗ §11)
export const POST = defineRoute({ permission: ['activities', 'update'] }, async ({ session, params, scope }) => {
  return completeActivity(session.user, scope, params.id)
})
