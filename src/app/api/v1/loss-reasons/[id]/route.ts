import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { deleteLossReason, updateLossReason } from '@/modules/deals/pipelines'

const updateSchema = z.object({
  name: z.string().trim().min(1, 'Укажите название причины').max(200),
})

export const PATCH = defineRoute({ permission: ['settings', 'manage'], body: updateSchema }, async ({ session, params, body }) => {
  await updateLossReason(session.user, params.id, body.name)
  return { ok: true }
})

export const DELETE = defineRoute({ permission: ['settings', 'manage'] }, async ({ session, params }) => {
  await deleteLossReason(session.user, params.id)
  return { ok: true }
})
