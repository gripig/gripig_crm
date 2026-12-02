import { defineRoute } from '@/lib/api'
import { restoreLead } from '@/modules/leads/service'

export const POST = defineRoute({ permission: ['leads', 'delete'] }, async ({ session, params, scope }) => {
  return restoreLead(session.user, scope, params.id)
})
