import { defineRoute } from '@/lib/api'
import { restoreDeal } from '@/modules/deals/service'

export const POST = defineRoute({ permission: ['deals', 'delete'] }, async ({ session, params, scope }) => {
  return restoreDeal(session.user, scope, params.id)
})
