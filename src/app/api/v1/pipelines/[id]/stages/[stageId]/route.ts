import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { deleteStage, updateStage } from '@/modules/deals/pipelines'

const updateSchema = z.object({
  name: z.string().trim().min(1, 'Укажите название этапа').max(100).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Цвет — hex вида #94a3b8').optional(),
  kind: z.enum(['OPEN', 'WON', 'LOST']).optional(),
})

const deleteSchema = z.object({
  targetStageId: z.string().optional(),
})

export const PATCH = defineRoute({ permission: ['settings', 'manage'], body: updateSchema }, async ({ session, params, body }) => {
  await updateStage(session.user, params.stageId, body)
  return { ok: true }
})

// Удаление этапа: при наличии сделок требуется targetStageId для переноса (ТЗ §9)
export const DELETE = defineRoute({ permission: ['settings', 'manage'] }, async ({ session, params, query }) => {
  const targetStageId = query.get('targetStageId') ?? undefined
  await deleteStage(session.user, params.stageId, targetStageId)
  return { ok: true }
})
