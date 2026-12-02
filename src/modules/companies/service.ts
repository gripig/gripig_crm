import { EntityType } from '@prisma/client'
import type { Prisma } from '@prisma/client'
import { prisma, org } from '@/lib/db'
import { errors } from '@/lib/errors'
import { AuditAction, writeAudit, diffFields, responsibleNameMap } from '@/lib/audit'
import { responsibleFilter, scopeFor, assertRecordVisible } from '@/lib/permissions'
import type { SessionContext } from '@/lib/auth'
import { fullName } from '@/lib/phone'

type Actor = SessionContext['user']
type Scope = 'ALL' | 'DEPARTMENT' | 'OWN' | null

const responsibleSelect = { select: { id: true, firstName: true, lastName: true, middleName: true } } as const

type CompanyWithResponsible = Prisma.CompanyGetPayload<{
  include: { responsible: typeof responsibleSelect }
}>

export interface CompanyDto {
  id: string
  name: string
  inn: string | null
  phone: string | null
  email: string | null
  website: string | null
  legalAddress: string | null
  physicalAddress: string | null
  comment: string | null
  responsibleId: string
  responsibleName: string
  deletedAt: string | null
  createdAt: string
  updatedAt: string
}

export function companyDto(company: CompanyWithResponsible): CompanyDto {
  return {
    id: company.id,
    name: company.name,
    inn: company.inn,
    phone: company.phone,
    email: company.email,
    website: company.website,
    legalAddress: company.legalAddress,
    physicalAddress: company.physicalAddress,
    comment: company.comment,
    responsibleId: company.responsibleId,
    responsibleName: fullName(company.responsible),
    deletedAt: company.deletedAt?.toISOString() ?? null,
    createdAt: company.createdAt.toISOString(),
    updatedAt: company.updatedAt.toISOString(),
  }
}

// ─── Нормализация названия для защиты от дублей (ТЗ §7) ───

const LEGAL_FORMS = /^((ооо|оао|зао|пао|ао|ип|оо|llc|inc|ltd)\s+)?/

export function normalizeCompanyName(raw?: string | null): string | null {
  if (!raw) return null
  const cleaned = raw
    .toLowerCase()
    .replace(/[«»"'`.,;()\-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(LEGAL_FORMS, '')
    .trim()
  return cleaned.length >= 2 ? cleaned : null
}

export interface DuplicateCandidate {
  id: string
  name: string
  inn: string | null
  responsibleName: string
  reasons: string[]
}

/** Поиск похожих компаний: точный ИНН + нормализованное название (включая вхождение). */
export async function findCompanyDuplicates(
  organizationId: string,
  data: { name?: string | null; inn?: string | null },
  excludeId?: string,
): Promise<DuplicateCandidate[]> {
  const db = org(organizationId)
  const inn = data.inn?.trim() || null
  const normalizedName = normalizeCompanyName(data.name)
  if (!inn && !normalizedName) return []

  const conditions: Prisma.CompanyWhereInput[] = []
  if (inn) conditions.push({ inn })
  if (normalizedName) {
    // По БД ищем по подстроке, чтобы отловить вариации юр. формы и кавычек;
    // финальное сравнение — по нормализованным названиям в приложении.
    conditions.push({ name: { contains: normalizedName.slice(0, 30), mode: 'insensitive' } })
  }

  const candidates = await db.company.findMany({
    where: {
      deletedAt: null,
      ...(excludeId ? { id: { not: excludeId } } : {}),
      OR: conditions,
    },
    include: { responsible: responsibleSelect },
    take: 50,
  })

  const seen = new Map<string, DuplicateCandidate>()
  for (const company of candidates) {
    const reasons: string[] = []
    if (inn && company.inn === inn) reasons.push('ИНН совпадает')
    if (normalizedName) {
      const candidateName = normalizeCompanyName(company.name)
      if (
        candidateName &&
        (candidateName === normalizedName || candidateName.includes(normalizedName) || normalizedName.includes(candidateName))
      ) {
        reasons.push('похожее название')
      }
    }
    if (!reasons.length) continue
    seen.set(company.id, {
      id: company.id,
      name: company.name,
      inn: company.inn,
      responsibleName: fullName(company.responsible),
      reasons,
    })
  }
  return [...seen.values()].slice(0, 5)
}

// ─── Список ───

export interface ListCompaniesOptions {
  page: number
  pageSize: number
  q?: string
  responsibleId?: string
  deleted?: boolean
  sort?: 'name' | 'createdAt' | 'updatedAt'
  dir?: 'asc' | 'desc'
}

export async function listCompanies(
  actor: Actor,
  options: ListCompaniesOptions,
): Promise<{ items: CompanyDto[]; total: number }> {
  const db = org(actor.organizationId)
  const scope = await scopeFor(actor, 'companies')
  const responsibleIds = await responsibleFilter(actor, scope)

  const where: Prisma.CompanyWhereInput = {
    deletedAt: options.deleted ? { not: null } : null,
    ...(responsibleIds !== undefined
      ? { responsibleId: typeof responsibleIds === 'string' ? responsibleIds : { in: responsibleIds } }
      : {}),
    ...(options.responsibleId ? { responsibleId: options.responsibleId } : {}),
    ...(options.q
      ? {
          OR: [
            { name: { contains: options.q, mode: 'insensitive' } },
            { inn: { contains: options.q } },
            { phone: { contains: options.q } },
            { email: { contains: options.q, mode: 'insensitive' } },
            { website: { contains: options.q, mode: 'insensitive' } },
          ],
        }
      : {}),
  }
  const orderBy: Prisma.CompanyOrderByWithRelationInput =
    options.sort === 'name' ? { name: options.dir ?? 'asc' } : { [options.sort ?? 'createdAt']: options.dir ?? 'desc' }

  const [rows, total] = await Promise.all([
    db.company.findMany({
      where,
      include: { responsible: responsibleSelect },
      orderBy,
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    }),
    db.company.count({ where }),
  ])
  return { items: rows.map(companyDto), total }
}

// ─── Валидация ───

export function validateInn(inn?: string | null): string | null {
  if (!inn) return null
  const digits = inn.replace(/\D/g, '')
  if (digits.length !== 10 && digits.length !== 12) {
    throw errors.badRequest('ИНН должен содержать 10 или 12 цифр')
  }
  return digits
}

// ─── Создание ───

export interface CompanyData {
  name: string
  inn?: string | null
  phone?: string | null
  email?: string | null
  website?: string | null
  legalAddress?: string | null
  physicalAddress?: string | null
  comment?: string | null
  responsibleId?: string
}

export async function createCompany(actor: Actor, data: CompanyData): Promise<CompanyDto> {
  const organizationId = actor.organizationId
  const db = org(organizationId)

  const responsibleId = data.responsibleId ?? actor.id
  const responsible = await db.user.findFirst({ where: { id: responsibleId, isActive: true } })
  if (!responsible) throw errors.badRequest('Указанный ответственный не найден или заблокирован')

  const inn = validateInn(data.inn)
  if (inn) {
    const existing = await db.company.findFirst({ where: { inn, deletedAt: null } })
    if (existing) throw errors.conflict(`Компания с таким ИНН уже существует: «${existing.name}»`)
  }

  const company = await prisma.company.create({
    data: {
      organizationId,
      name: data.name,
      inn,
      phone: data.phone?.trim() || null,
      email: data.email?.trim().toLowerCase() || null,
      website: data.website?.trim() || null,
      legalAddress: data.legalAddress?.trim() || null,
      physicalAddress: data.physicalAddress?.trim() || null,
      comment: data.comment?.trim() || null,
      responsibleId,
    },
    include: { responsible: responsibleSelect },
  })

  await prisma.$transaction(async (tx) => {
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.CREATED,
      entityType: EntityType.COMPANY,
      entityId: company.id,
      newValue: company.name,
    })
  })

  return companyDto(company)
}

// ─── Редактирование ───

export interface CompanyUpdateData {
  name?: string
  inn?: string | null
  phone?: string | null
  email?: string | null
  website?: string | null
  legalAddress?: string | null
  physicalAddress?: string | null
  comment?: string | null
  responsibleId?: string
}

export async function updateCompany(actor: Actor, scope: Scope, id: string, data: CompanyUpdateData): Promise<CompanyDto> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const target = await db.company.findFirst({ where: { id }, include: { responsible: responsibleSelect } })
  if (!target) throw errors.notFound('Компания не найдена')
  await assertRecordVisible(actor, scope, target)

  if (data.responsibleId && data.responsibleId !== target.responsibleId) {
    const responsible = await db.user.findFirst({ where: { id: data.responsibleId, isActive: true } })
    if (!responsible) throw errors.badRequest('Указанный ответственный не найден или заблокирован')
  }

  const inn = data.inn !== undefined ? validateInn(data.inn) : target.inn
  if (inn && inn !== target.inn) {
    const existing = await db.company.findFirst({ where: { inn, deletedAt: null, id: { not: id } } })
    if (existing) throw errors.conflict(`Компания с таким ИНН уже существует: «${existing.name}»`)
  }

  const after = {
    name: data.name ?? target.name,
    inn,
    phone: data.phone !== undefined ? data.phone?.trim() || null : target.phone,
    email: data.email !== undefined ? data.email?.trim().toLowerCase() || null : target.email,
    website: data.website !== undefined ? data.website?.trim() || null : target.website,
    legalAddress: data.legalAddress !== undefined ? data.legalAddress?.trim() || null : target.legalAddress,
    physicalAddress: data.physicalAddress !== undefined ? data.physicalAddress?.trim() || null : target.physicalAddress,
    comment: data.comment !== undefined ? data.comment?.trim() || null : target.comment,
    responsibleId: data.responsibleId ?? target.responsibleId,
  }

  const updated = await prisma.$transaction(async (tx) => {
    const names = await responsibleNameMap(organizationId, [target.responsibleId, after.responsibleId])
    const changes = diffFields(target as unknown as Record<string, unknown>, after as unknown as Record<string, unknown>, {
      responsibleId: (value) => (value == null ? null : names.get(String(value)) ?? null),
    })
    for (const change of changes) {
      await writeAudit(tx, {
        organizationId,
        actorUserId: actor.id,
        action: AuditAction.UPDATED,
        entityType: EntityType.COMPANY,
        entityId: target.id,
        field: change.field,
        oldValue: change.oldValue,
        newValue: change.newValue,
      })
    }
    return tx.company.update({
      where: { id: target.id, organizationId },
      data: after,
      include: { responsible: responsibleSelect },
    })
  })

  return companyDto(updated)
}

// ─── Мягкое удаление / восстановление ───

export async function deleteCompany(actor: Actor, scope: Scope, id: string): Promise<void> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const target = await db.company.findFirst({ where: { id } })
  if (!target || target.deletedAt) throw errors.notFound('Компания не найдена')
  await assertRecordVisible(actor, scope, target)

  await prisma.$transaction(async (tx) => {
    await tx.company.update({ where: { id: target.id, organizationId }, data: { deletedAt: new Date() } })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.DELETED,
      entityType: EntityType.COMPANY,
      entityId: target.id,
      oldValue: target.name,
    })
  })
}

export async function restoreCompany(actor: Actor, scope: Scope, id: string): Promise<CompanyDto> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const target = await db.company.findFirst({ where: { id }, include: { responsible: responsibleSelect } })
  if (!target || !target.deletedAt) throw errors.notFound('Удалённая компания не найдена')
  await assertRecordVisible(actor, scope, target)

  if (target.inn) {
    const conflicting = await db.company.findFirst({ where: { inn: target.inn, deletedAt: null, id: { not: id } } })
    if (conflicting) throw errors.conflict(`ИНН ${target.inn} уже занят компанией «${conflicting.name}»`)
  }

  const restored = await prisma.$transaction(async (tx) => {
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.RESTORED,
      entityType: EntityType.COMPANY,
      entityId: target.id,
      newValue: target.name,
    })
    return tx.company.update({
      where: { id: target.id, organizationId },
      data: { deletedAt: null },
      include: { responsible: responsibleSelect },
    })
  })
  return companyDto(restored)
}

// ─── Карточка со связанными данными (ТЗ §7) ───

export async function getCompanyCard(actor: Actor, scope: Scope, id: string) {
  const db = org(actor.organizationId)
  const company = await db.company.findFirst({
    where: { id },
    include: { responsible: responsibleSelect },
  })
  if (!company) throw errors.notFound('Компания не найдена')
  await assertRecordVisible(actor, scope, company)

  const [contacts, leads, deals, contactsCount] = await Promise.all([
    db.contact.findMany({
      where: { companyId: id, deletedAt: null, mergedIntoId: null },
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: { responsible: { select: { firstName: true, lastName: true } } },
    }),
    db.lead.findMany({
      where: { companyId: id, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: { status: { select: { name: true, color: true } } },
    }),
    db.deal.findMany({
      where: { companyId: id, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: { stage: { select: { name: true, color: true } } },
    }),
    db.contact.count({ where: { companyId: id, deletedAt: null, mergedIntoId: null } }),
  ])

  return {
    company: companyDto(company),
    contacts: contacts.map((c) => ({
      id: c.id,
      name: fullName(c),
      position: c.position,
      phone: c.phone,
      email: c.email,
      responsibleName: fullName(c.responsible),
    })),
    contactsCount,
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
  }
}
