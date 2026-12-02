import { defineRoute } from '@/lib/api'
import { blockUser } from '@/modules/users/service'

export const POST = defineRoute({ permission: ['users', 'manage'] }, async ({ session, params }) => {
  await blockUser(session, params.id)
  return { ok: true }
})
