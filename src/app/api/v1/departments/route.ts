import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { createDepartment, listDepartments } from '@/modules/settings/service'

const createSchema = z.object({
  name: z.string().trim().min(1, 'Укажите название отдела').max(200),
  parentId: z.string().nullish(),
})

export const GET = defineRoute({ permission: ['users', 'view'] }, async ({ session }) => {
  return listDepartments(session)
})

export const POST = defineRoute({ permission: ['users', 'manage'], body: createSchema }, async ({ session, body }) => {
  return createDepartment(session, body)
})
