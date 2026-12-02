import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { getOrganization, updateOrganization } from '@/modules/settings/service'

const updateSchema = z.object({
  name: z.string().trim().min(1, 'Укажите название организации').max(200).optional(),
  timezone: z.string().max(100).optional(),
  currencyDefault: z.string().regex(/^[A-Z]{3}$/, 'Недопустимая валюта').optional(),
  leadDistributionMode: z.enum(['ROUND_ROBIN', 'FIXED_USER', 'MANUAL']).optional(),
  defaultResponsibleId: z.string().uuid('Некорректный сотрудник').nullish(),
})

export const GET = defineRoute({ permission: ['settings', 'view'] }, async ({ session }) => {
  return getOrganization(session)
})

export const PUT = defineRoute({ permission: ['settings', 'manage'], body: updateSchema }, async ({ session, body }) => {
  return updateOrganization(session, {
    name: body.name,
    timezone: body.timezone,
    currencyDefault: body.currencyDefault,
    leadDistributionMode: body.leadDistributionMode,
    defaultResponsibleId: body.defaultResponsibleId !== undefined ? body.defaultResponsibleId || null : undefined,
  })
})
