import { z } from 'zod'
import { org } from '@/lib/db'
import { defineRoute } from '@/lib/api'
import { errors } from '@/lib/errors'
import { requirePermission } from '@/lib/permissions'
import { companyDto, deleteCompany, getCompanyCard, updateCompany } from '@/modules/companies/service'

const updateSchema = z.object({
  name: z.string().trim().min(2, 'Укажите название компании (минимум 2 символа)').max(200).optional(),
  inn: z.string().trim().max(12).nullish(),
  phone: z.string().trim().max(50).nullish(),
  email: z.string().trim().email('Некорректный email').max(200).nullish().or(z.literal('')),
  website: z.string().trim().max(200).nullish().or(z.literal('')),
  legalAddress: z.string().trim().max(500).nullish().or(z.literal('')),
  physicalAddress: z.string().trim().max(500).nullish().or(z.literal('')),
  comment: z.string().trim().max(2000).nullish().or(z.literal('')),
  responsibleId: z.string().uuid('Некорректный ответственный').optional(),
})

export const GET = defineRoute({ permission: ['companies', 'view'] }, async ({ session, params, scope }) => {
  return getCompanyCard(session.user, scope, params.id)
})

export const PATCH = defineRoute({ permission: ['companies', 'update'], body: updateSchema }, async ({ session, params, body, scope }) => {
  // Смена ответственного требует права reassign (ТЗ §13.3)
  if (body.responsibleId) {
    const db = org(session.user.organizationId)
    const target = await db.company.findFirst({ where: { id: params.id } })
    if (!target) throw errors.notFound('Компания не найдена')
    if (body.responsibleId !== target.responsibleId) {
      await requirePermission(session.user, 'companies', 'reassign')
    }
  }
  return updateCompany(session.user, scope, params.id, body)
})

export const DELETE = defineRoute({ permission: ['companies', 'delete'] }, async ({ session, params, scope }) => {
  await deleteCompany(session.user, scope, params.id)
  return { ok: true }
})
