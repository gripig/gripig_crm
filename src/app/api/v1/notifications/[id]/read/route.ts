import { defineRoute } from '@/lib/api'
import { errors } from '@/lib/errors'
import { markNotificationRead } from '@/modules/notifications/service'

// Отметить уведомление прочитанным
export const POST = defineRoute({}, async ({ session, params }) => {
  try {
    return await markNotificationRead(session.user, params.id)
  } catch {
    throw errors.notFound('Уведомление не найдено')
  }
})
