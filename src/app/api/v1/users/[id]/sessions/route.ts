import { defineRoute } from '@/lib/api'
import { listActiveSessions, revokeUserSessions } from '@/modules/users/service'

export const GET = defineRoute({ permission: ['users', 'view'] }, async ({ session, params }) => {
  return listActiveSessions(session, params.id)
})

export const DELETE = defineRoute({ permission: ['users', 'manage'] }, async ({ session, params }) => {
  return revokeUserSessions(session, params.id)
})
