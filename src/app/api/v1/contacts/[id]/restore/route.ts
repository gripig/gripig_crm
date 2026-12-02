import { defineRoute } from '@/lib/api'
import { restoreContact } from '@/modules/contacts/service'

export const POST = defineRoute({ permission: ['contacts', 'delete'] }, async ({ session, params, scope }) => {
  return restoreContact(session.user, scope, params.id)
})
