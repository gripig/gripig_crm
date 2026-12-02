import { z } from 'zod'
import { org } from '@/lib/db'
import { defineRoute } from '@/lib/api'
import { errors } from '@/lib/errors'
import { createStage } from '@/modules/deals/pipelines'

// Чтение этапов воронки — для выбора при конвертации и создании сделки (ТЗ §8.4/§9)
export const GET = defineRoute({ auth: true }, async ({ session, params }) => {
  const db = org(session.user.organizationId)
  const pipeline = await db.salesPipeline.findFirst({ where: { id: params.id, deletedAt: null } })
  if (!pipeline) throw errors.notFound('Воронка не найдена')
  const stages = await db.salesPipelineStage.findMany({
    where: { pipelineId: params.id },
    orderBy: { sortOrder: 'asc' },
    select: { id: true, name: true, color: true, kind: true },
  })
  return { items: stages }
})

const createSchema = z.object({
  name: z.string().trim().min(1, 'Укажите название этапа').max(100),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Цвет — hex вида #94a3b8').optional(),
  kind: z.enum(['OPEN', 'WON', 'LOST']).optional(),
})

export const POST = defineRoute({ permission: ['settings', 'manage'], body: createSchema }, async ({ session, params, body }) => {
  await createStage(session.user, params.id, body)
  return { ok: true }
})
