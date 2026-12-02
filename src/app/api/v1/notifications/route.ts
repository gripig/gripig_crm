import { defineRoute } from '@/lib/api'
import { listNotifications } from '@/modules/notifications/service'

// Список уведомлений пользователя + счётчик непрочитанных (колокольчик опрашивает раз в 60 с)
export const GET = defineRoute({}, async ({ session, query }) => {
  return listNotifications(session.user, {
    unreadOnly: query.get('unreadOnly') === 'true',
    page: Number(query.get('page') ?? '1') || 1,
  })
})
