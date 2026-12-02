import { defineRoute } from '@/lib/api'
import { errors } from '@/lib/errors'
import { revokeApiKey } from '@/modules/integrations/service'

// Отзыв API-ключа (ТЗ §14)
export const POST = defineRoute({ permission: ['settings', 'manage'] }, async ({ session, params }) => {
  try {
    return await revokeApiKey(session.user, params.id)
  } catch {
    throw errors.notFound('API-ключ не найден')
  }
})
