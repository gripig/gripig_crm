import { z } from 'zod'
import { org } from '@/lib/db'
import { defineRoute } from '@/lib/api'
import { errors } from '@/lib/errors'
import { userDto, updateUser, UpdateUserData } from '@/modules/users/service'

const updateSchema = z.object({
  firstName: z.string().trim().min(1, 'Укажите имя').max(100).optional(),
  lastName: z.string().trim().max(100).nullish(),
  middleName: z.string().trim().max(100).nullish(),
  phone: z.string().trim().max(50).nullish(),
  departmentId: z.string().nullish(),
})

export const GET = defineRoute({ permission: ['users', 'view'] }, async ({ session, params }) => {
  const db = org(session.user.organizationId)
  const user = await db.user.findFirst({
    where: { id: params.id },
    include: { roles: { include: { role: true } }, department: true, permissions: true },
  })
  if (!user) throw errors.notFound('Пользователь не найден')
  return {
    user: userDto(user),
    permissionOverrides: user.permissions.map((p) => ({
      module: p.module,
      action: p.action,
      state: p.state,
      scope: p.scope,
    })),
  }
})

export const PATCH = defineRoute({ permission: ['users', 'manage'], body: updateSchema }, async ({ session, params, body }) => {
  return updateUser(session, params.id, body as UpdateUserData)
})

// Удаление пользователя не предусмотрено ТЗ (только блокировка) — защита от потери истории
export const DELETE = defineRoute({ permission: ['users', 'manage'] }, async () => {
  throw errors.badRequest('Удаление пользователей не поддерживается. Используйте блокировку')
})
