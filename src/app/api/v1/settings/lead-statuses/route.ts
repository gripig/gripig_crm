import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { createLeadStatus, listLeadStatuses } from '@/modules/settings/lead-statuses'

// Список статусов доски лидов — любому аутентифицированному (нужен для Kanban и форм)
export const GET = defineRoute({ auth: true }, async ({ session }) => {
  return { items: await listLeadStatuses(session.user.organizationId) }
})

const createSchema = z.object({
  name: z.string().trim().min(1, 'Укажите название статуса').max(100),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Цвет — hex вида #94a3b8').optional(),
  kind: z.enum(['OPEN', 'LOST', 'CONVERTED']).optional(),
  isInitial: z.boolean().optional(),
})

// Создание статуса — только управление настройками (ТЗ §8.2)
export const POST = defineRoute({ permission: ['settings', 'manage'], body: createSchema }, async ({ session, body }) => {
  return createLeadStatus(session.user, body)
})
