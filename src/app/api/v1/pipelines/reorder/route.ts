import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { reorderPipelines } from '@/modules/deals/pipelines'

const reorderSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, 'Передан пустой порядок'),
})

export const POST = defineRoute({ permission: ['settings', 'manage'], body: reorderSchema }, async ({ session, body }) => {
  await reorderPipelines(session.user, body.ids)
  return { ok: true }
})
