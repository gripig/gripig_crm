import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { rescheduleActivity } from '@/modules/activities/service'

const rescheduleSchema = z.object({
  startAt: z.string().min(1, 'Укажите новую дату и время'),
  endAt: z.string().nullish().or(z.literal('')),
  reminderAt: z.string().nullish().or(z.literal('')),
})

// Перенос дела на другое время (ТЗ §11), в том числе перетаскиванием в календаре
export const POST = defineRoute({ permission: ['activities', 'update'], body: rescheduleSchema }, async ({ session, params, body, scope }) => {
  return rescheduleActivity(session.user, scope, params.id, {
    startAt: body.startAt,
    endAt: body.endAt || null,
    reminderAt: body.reminderAt || null,
  })
})
