import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { deletePipeline, setDefaultPipeline, updatePipeline } from '@/modules/deals/pipelines'

const updateSchema = z.object({
  name: z.string().trim().min(1, 'Укажите название воронки').max(100).optional(),
  isDefault: z.boolean().optional(),
})

export const PATCH = defineRoute({ permission: ['settings', 'manage'], body: updateSchema }, async ({ session, params, body }) => {
  await updatePipeline(session.user, params.id, body)
  return { ok: true }
})

export const DELETE = defineRoute({ permission: ['settings', 'manage'] }, async ({ session, params }) => {
  await deletePipeline(session.user, params.id)
  return { ok: true }
})

// Назначение воронки основной
export const POST = defineRoute({ permission: ['settings', 'manage'] }, async ({ session, params }) => {
  await setDefaultPipeline(session.user, params.id)
  return { ok: true }
})
