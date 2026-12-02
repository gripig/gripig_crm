import { defineRoute } from '@/lib/api'
import { resetUserPassword } from '@/modules/users/service'

export const POST = defineRoute({ permission: ['users', 'manage'] }, async ({ session, params }) => {
  return resetUserPassword(session, params.id)
})
