import { defineRoute } from '@/lib/api'
import { cancelActivity } from '@/modules/activities/service'

// Отмена дела (ТЗ §11)
export const POST = defineRoute({ permission: ['activities', 'update'] }, async ({ session, params, scope }) => {
  return cancelActivity(session.user, scope, params.id)
})
