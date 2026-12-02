import { z } from 'zod'
import { defineRoute, paginationSchema } from '@/lib/api'
import { createUser, listUsers } from '@/modules/users/service'

const createSchema = z.object({
  email: z.email('Укажите корректный email').toLowerCase(),
  firstName: z.string().trim().min(1, 'Укажите имя').max(100),
  lastName: z.string().trim().max(100).nullish(),
  middleName: z.string().trim().max(100).nullish(),
  phone: z.string().trim().max(50).nullish(),
  departmentId: z.string().nullish(),
  roleIds: z.array(z.string()).default([]),
  password: z.string().min(8, 'Пароль должен быть не короче 8 символов').max(128).optional(),
})

export const GET = defineRoute({ permission: ['users', 'view'] }, async ({ session, query }) => {
  const { page, pageSize, q } = paginationSchema.parse(Object.fromEntries(query))
  return listUsers(session, { page, pageSize, q })
})

export const POST = defineRoute({ permission: ['users', 'manage'], body: createSchema }, async ({ session, body }) => {
  return createUser(session, body)
})
