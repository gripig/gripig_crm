import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { setUserRoles } from '@/modules/users/service'

const schema = z.object({ roleIds: z.array(z.string()).default([]) })

export const PUT = defineRoute({ permission: ['users', 'manage'], body: schema }, async ({ session, params, body }) => {
  return setUserRoles(session, params.id, body.roleIds)
})
