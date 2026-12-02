import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { deleteDepartment, updateDepartment } from '@/modules/settings/service'

const updateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  parentId: z.string().nullish(),
})

export const PATCH = defineRoute({ permission: ['users', 'manage'], body: updateSchema }, async ({ session, params, body }) => {
  return updateDepartment(session, params.id, body)
})

export const DELETE = defineRoute({ permission: ['users', 'manage'] }, async ({ session, params }) => {
  await deleteDepartment(session, params.id)
  return { ok: true }
})
