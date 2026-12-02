import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { setUserPermissions, PermissionOverride } from '@/modules/users/service'

const schema = z.object({
  overrides: z
    .array(
      z.object({
        module: z.string(),
        action: z.string(),
        state: z.enum(['ALLOW', 'DENY']),
        scope: z.enum(['ALL', 'DEPARTMENT', 'OWN']).nullish(),
      }),
    )
    .default([]),
})

export const PUT = defineRoute(
  { permission: ['users', 'manage'], body: schema },
  async ({ session, params, body }) => {
    await setUserPermissions(session, params.id, body.overrides as PermissionOverride[])
    return { ok: true }
  },
)
