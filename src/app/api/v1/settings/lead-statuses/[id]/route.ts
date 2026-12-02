import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { deleteLeadStatus, updateLeadStatus } from '@/modules/settings/lead-statuses'

const updateSchema = z.object({
  name: z.string().trim().min(1, 'Укажите название статуса').max(100).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Цвет — hex вида #94a3b8').optional(),
  kind: z.enum(['OPEN', 'LOST', 'CONVERTED']).optional(),
  isInitial: z.boolean().optional(),
})

export const PATCH = defineRoute({ permission: ['settings', 'manage'], body: updateSchema }, async ({ session, params, body }) => {
  return updateLeadStatus(session.user, params.id, body)
})

export const DELETE = defineRoute({ permission: ['settings', 'manage'] }, async ({ session, params }) => {
  await deleteLeadStatus(session.user, params.id)
  return { ok: true }
})
