import { defineRoute } from '@/lib/api'
import { unblockUser } from '@/modules/users/service'

export const POST = defineRoute({ permission: ['users', 'manage'] }, async ({ session, params }) => {
  await unblockUser(session, params.id)
  return { ok: true }
})
