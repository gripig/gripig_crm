import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { deleteRole, getRole, updateRole } from '@/modules/roles/service'

const updateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(500).nullish(),
})

export const GET = defineRoute({ permission: ['users', 'view'] }, async ({ session, params }) => {
  return getRole(session, params.id)
})

export const PATCH = defineRoute({ permission: ['users', 'manage'], body: updateSchema }, async ({ session, params, body }) => {
  return updateRole(session, params.id, body)
})

export const DELETE = defineRoute({ permission: ['users', 'manage'] }, async ({ session, params }) => {
  await deleteRole(session, params.id)
  return { ok: true }
})
