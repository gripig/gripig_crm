import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { reorderStages } from '@/modules/deals/pipelines'

const reorderSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, 'Передан пустой порядок'),
})

export const POST = defineRoute({ permission: ['settings', 'manage'], body: reorderSchema }, async ({ session, params, body }) => {
  await reorderStages(session.user, params.id, body.ids)
  return { ok: true }
})
