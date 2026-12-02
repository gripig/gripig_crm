import { defineRoute } from '@/lib/api'
import { markAllNotificationsRead } from '@/modules/notifications/service'

// Отметить все уведомления пользователя прочитанными
export const POST = defineRoute({}, async ({ session }) => {
  return markAllNotificationsRead(session.user)
})
