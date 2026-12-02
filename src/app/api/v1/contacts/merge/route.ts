import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { mergeContacts } from '@/modules/contacts/service'

const mergeSchema = z.object({
  primaryId: z.string().min(1, 'Укажите основной контакт'),
  mergedId: z.string().min(1, 'Укажите объединяемый контакт'),
})

// Объединение дублей (ТЗ §6). Право bulk — операция над несколькими записями (ТЗ §13.3)
export const POST = defineRoute({ permission: ['contacts', 'bulk'], body: mergeSchema }, async ({ session, body, scope }) => {
  return mergeContacts(session.user, scope, body.primaryId, body.mergedId)
})
