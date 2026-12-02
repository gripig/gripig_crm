import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { createApiKey, listApiKeys } from '@/modules/integrations/service'

const createSchema = z.object({
  name: z.string().trim().min(1, 'Укажите название ключа').max(100),
  rateLimitPerMin: z.coerce.number().int().min(1).max(600).optional(),
})

// Управление API-ключами (ТЗ §14) — суперадмин / настройки
export const GET = defineRoute({ permission: ['settings', 'manage'] }, async ({ session }) => {
  return listApiKeys(session.user)
})

export const POST = defineRoute({ permission: ['settings', 'manage'], body: createSchema }, async ({ session, body }) => {
  return createApiKey(session.user, { name: body.name, rateLimitPerMin: body.rateLimitPerMin })
})
