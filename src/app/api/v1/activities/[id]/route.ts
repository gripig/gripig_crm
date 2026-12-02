import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { deleteActivity, updateActivity } from '@/modules/activities/service'

const updateSchema = z.object({
  title: z.string().trim().min(1, 'Укажите название дела').max(200).optional(),
  typeId: z.string().optional(),
  description: z.string().trim().max(2000).nullish().or(z.literal('')),
  startAt: z.string().optional(),
  endAt: z.string().nullish().or(z.literal('')),
  responsibleId: z.string().uuid('Некорректный ответственный').optional(),
  reminderAt: z.string().nullish().or(z.literal('')),
  leadId: z.string().nullish(),
  dealId: z.string().nullish(),
  contactId: z.string().nullish(),
  companyId: z.string().nullish(),
})

export const PATCH = defineRoute({ permission: ['activities', 'update'], body: updateSchema }, async ({ session, params, body, scope }) => {
  return updateActivity(session.user, scope, params.id, {
    title: body.title,
    typeId: body.typeId,
    description: body.description !== undefined ? body.description || null : undefined,
    startAt: body.startAt,
    endAt: body.endAt !== undefined ? body.endAt || null : undefined,
    responsibleId: body.responsibleId,
    reminderAt: body.reminderAt !== undefined ? body.reminderAt || null : undefined,
    leadId: body.leadId !== undefined ? body.leadId || null : undefined,
    dealId: body.dealId !== undefined ? body.dealId || null : undefined,
    contactId: body.contactId !== undefined ? body.contactId || null : undefined,
    companyId: body.companyId !== undefined ? body.companyId || null : undefined,
  })
})

export const DELETE = defineRoute({ permission: ['activities', 'delete'] }, async ({ session, params, scope }) => {
  await deleteActivity(session.user, scope, params.id)
  return { ok: true }
})
