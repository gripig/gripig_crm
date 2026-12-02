import { defineRoute } from '@/lib/api'
import { restoreCompany } from '@/modules/companies/service'

export const POST = defineRoute({ permission: ['companies', 'delete'] }, async ({ session, params, scope }) => {
  return restoreCompany(session.user, scope, params.id)
})
