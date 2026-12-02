import { z } from 'zod'
import { org } from '@/lib/db'
import { defineRoute } from '@/lib/api'
import { errors } from '@/lib/errors'
import { requirePermission, assertRecordVisible } from '@/lib/permissions'
import { contactDto, updateContact, deleteContact } from '@/modules/contacts/service'

const updateSchema = z.object({
  firstName: z.string().trim().min(1, 'Укажите имя').max(100).optional(),
  lastName: z.string().trim().max(100).nullish(),
  middleName: z.string().trim().max(100).nullish(),
  phone: z.string().trim().max(50).nullish().or(z.literal('')),
  email: z.string().trim().max(200).nullish().or(z.literal('')),
  companyId: z.string().nullish(),
  position: z.string().trim().max(200).nullish().or(z.literal('')),
  comment: z.string().trim().max(2000).nullish().or(z.literal('')),
  sourceId: z.string().nullish(),
  responsibleId: z.string().uuid('Некорректный ответственный').optional(),
})

// Карточка контакта: основная информация + связанные лиды и сделки (ТЗ §6)
export const GET = defineRoute({ permission: ['contacts', 'view'] }, async ({ session, params, scope }) => {
  const db = org(session.user.organizationId)
  const contact = await db.contact.findFirst({
    where: { id: params.id },
    include: {
      company: { select: { id: true, name: true, deletedAt: true } },
      source: { select: { id: true, name: true } },
      responsible: { select: { id: true, firstName: true, lastName: true, middleName: true } },
    },
  })
  if (!contact) throw errors.notFound('Контакт не найден')
  await assertRecordVisible(session.user, scope, contact)

  const [leads, deals, leadsCount, dealsCount] = await Promise.all([
    db.lead.findMany({
      where: { contactId: params.id, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: { status: { select: { name: true, color: true } } },
    }),
    db.deal.findMany({
      where: { contactId: params.id, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: { stage: { select: { name: true, color: true } } },
    }),
    db.lead.count({ where: { contactId: params.id, deletedAt: null } }),
    db.deal.count({ where: { contactId: params.id, deletedAt: null } }),
  ])

  return {
    contact: contactDto(contact),
    leads: leads.map((l) => ({
      id: l.id,
      title: l.title,
      statusName: l.status.name,
      statusColor: l.status.color,
      createdAt: l.createdAt.toISOString(),
    })),
    deals: deals.map((d) => ({
      id: d.id,
      title: d.title,
      stageName: d.stage.name,
      stageColor: d.stage.color,
      createdAt: d.createdAt.toISOString(),
    })),
    leadsCount,
    dealsCount,
  }
})

export const PATCH = defineRoute({ permission: ['contacts', 'update'], body: updateSchema }, async ({ session, params, body, scope }) => {
  // Смена ответственного требует права reassign (ТЗ §13.3)
  if (body.responsibleId) {
    const db = org(session.user.organizationId)
    const target = await db.contact.findFirst({ where: { id: params.id } })
    if (!target) throw errors.notFound('Контакт не найден')
    if (body.responsibleId !== target.responsibleId) {
      await requirePermission(session.user, 'contacts', 'reassign')
    }
  }
  return updateContact(session.user, scope, params.id, body)
})

export const DELETE = defineRoute({ permission: ['contacts', 'delete'] }, async ({ session, params, scope }) => {
  await deleteContact(session.user, scope, params.id)
  return { ok: true }
})
