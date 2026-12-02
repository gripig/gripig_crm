import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { setRolePermissions, RoleRow } from '@/modules/roles/service'

const schema = z.object({
  rows: z
    .array(
      z.object({
        module: z.string(),
        action: z.string(),
        allowed: z.boolean(),
        scope: z.enum(['ALL', 'DEPARTMENT', 'OWN']).nullish(),
      }),
    )
    .default([]),
})

export const PUT = defineRoute({ permission: ['users', 'manage'], body: schema }, async ({ session, params, body }) => {
  await setRolePermissions(session, params.id, body.rows as RoleRow[])
  return { ok: true }
})
