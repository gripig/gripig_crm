import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { createRole, listRoles } from '@/modules/roles/service'

const createSchema = z.object({
  name: z.string().trim().min(1, 'Укажите название роли').max(100),
  description: z.string().trim().max(500).nullish(),
})

export const GET = defineRoute({ permission: ['users', 'view'] }, async ({ session }) => {
  return listRoles(session)
})

export const POST = defineRoute({ permission: ['users', 'manage'], body: createSchema }, async ({ session, body }) => {
  return createRole(session, body)
})
