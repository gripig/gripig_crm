import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { reorderLeadStatuses } from '@/modules/settings/lead-statuses'

const reorderSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, 'Передан пустой порядок'),
})

// Порядок статусов на доске (ТЗ §8.2)
export const POST = defineRoute({ permission: ['settings', 'manage'], body: reorderSchema }, async ({ session, body }) => {
  await reorderLeadStatuses(session.user, body.ids)
  return { ok: true }
})
