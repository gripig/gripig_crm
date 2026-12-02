import { EntityType } from '@prisma/client'
import type { Prisma } from '@prisma/client'
import { prisma, org } from '@/lib/db'
import { errors } from '@/lib/errors'
import { AuditAction, writeAudit, diffFields, responsibleNameMap, type Tx } from '@/lib/audit'
import { responsibleFilter, scopeFor, assertRecordVisible } from '@/lib/permissions'
import type { SessionContext } from '@/lib/auth'
import { fullName, normalizeEmail, normalizePhone } from '@/lib/phone'

type Actor = SessionContext['user']
type Scope = 'ALL' | 'DEPARTMENT' | 'OWN' | null

const responsibleSelect = { select: { id: true, firstName: true, lastName: true, middleName: true } } as const

type ContactWithRelations = Prisma.ContactGetPayload<{
  include: {
    company: { select: { id: true; name: true; deletedAt: true } }
    source: { select: { id: true; name: true } }
    responsible: typeof responsibleSelect
  }
}>

export interface ContactDto {
  id: string
  firstName: string
  lastName: string | null
  middleName: string | null
  phone: string | null
  email: string | null
  companyId: string | null
  companyName: string | null
  position: string | null
  comment: string | null
  sourceId: string | null
  sourceName: string | null
  responsibleId: string
  responsibleName: string
  mergedIntoId: string | null
  deletedAt: string | null
  createdAt: string
  updatedAt: string
}

export function contactDto(contact: ContactWithRelations): ContactDto {
  return {
    id: contact.id,
    firstName: contact.firstName,
    lastName: contact.lastName,
    middleName: contact.middleName,
    phone: contact.phone,
    email: contact.email,
    companyId: contact.companyId,
    companyName: contact.company?.name ?? null,
    position: contact.position,
    comment: contact.comment,
    sourceId: contact.sourceId,
    sourceName: contact.source?.name ?? null,
    responsibleId: contact.responsibleId,
    responsibleName: fullName(contact.responsible),
    mergedIntoId: contact.mergedIntoId,
    deletedAt: contact.deletedAt?.toISOString() ?? null,
    createdAt: contact.createdAt.toISOString(),
    updatedAt: contact.updatedAt.toISOString(),
  }
}

export function contactName(contact: { firstName: string; lastName?: string | null; middleName?: string | null }): string {
  return fullName(contact)
}

// ─── Поиск дублей по телефону/email (ТЗ §6) ───

export interface DuplicateContact {
  id: string
  name: string
  phone: string | null
  email: string | null
  companyName: string | null
  matchedBy: string
}

export async function findContactDuplicates(
  organizationId: string,
  data: { phone?: string | null; email?: string | null; firstName?: string | null; lastName?: string | null },
  excludeId?: string,
): Promise<DuplicateContact[]> {
  const db = org(organizationId)
  const phoneNormalized = normalizePhone(data.phone)
  const emailNormalized = normalizeEmail(data.email)
  const firstName = data.firstName?.trim() || null
  const lastName = data.lastName?.trim() || null

  const conditions: Prisma.ContactWhereInput[] = []
  if (phoneNormalized) conditions.push({ phoneNormalized })
  if (emailNormalized) conditions.push({ emailNormalized })
  if (firstName && lastName) {
    conditions.push({
      AND: [{ firstName: { equals: firstName, mode: 'insensitive' } }, { lastName: { equals: lastName, mode: 'insensitive' } }],
    })
  }
  if (!conditions.length) return []

  const candidates = await db.contact.findMany({
    where: {
      deletedAt: null,
      mergedIntoId: null,
      ...(excludeId ? { id: { not: excludeId } } : {}),
      OR: conditions,
    },
    include: { company: { select: { id: true, name: true, deletedAt: true } }, responsible: { select: { firstName: true, lastName: true } } },
    take: 5,
  })

  return candidates.map((c) => {
    const matchedBy: string[] = []
    if (phoneNormalized && c.phoneNormalized === phoneNormalized) matchedBy.push('телефон')
    if (emailNormalized && c.emailNormalized === emailNormalized) matchedBy.push('email')
    if (firstName && lastName && c.firstName.toLowerCase() === firstName.toLowerCase() && c.lastName?.toLowerCase() === lastName.toLowerCase()) {
      matchedBy.push('ФИО')
    }
    return {
      id: c.id,
      name: fullName(c),
      phone: c.phone,
      email: c.email,
      companyName: c.company?.name ?? null,
      matchedBy: matchedBy.join(', '),
    }
  })
}

// ─── Список ───

export interface ListContactsOptions {
  page: number
  pageSize: number
  q?: string
  companyId?: string
  responsibleId?: string
  sourceId?: string
  deleted?: boolean
  sort?: 'name' | 'createdAt' | 'updatedAt'
  dir?: 'asc' | 'desc'
}

export async function listContacts(
  actor: Actor,
  options: ListContactsOptions,
): Promise<{ items: ContactDto[]; total: number }> {
  const db = org(actor.organizationId)
  const scope = await scopeFor(actor, 'contacts')
  const responsibleIds = await responsibleFilter(actor, scope)

  const where: Prisma.ContactWhereInput = {
    deletedAt: options.deleted ? { not: null } : null,
    mergedIntoId: null,
    ...(responsibleIds !== undefined
      ? { responsibleId: typeof responsibleIds === 'string' ? responsibleIds : { in: responsibleIds } }
      : {}),
    ...(options.responsibleId ? { responsibleId: options.responsibleId } : {}),
    ...(options.companyId === 'none' ? { companyId: null } : options.companyId ? { companyId: options.companyId } : {}),
    ...(options.sourceId ? { sourceId: options.sourceId } : {}),
    ...(options.q
      ? {
          OR: [
            { firstName: { contains: options.q, mode: 'insensitive' } },
            { lastName: { contains: options.q, mode: 'insensitive' } },
            { middleName: { contains: options.q, mode: 'insensitive' } },
            { phone: { contains: options.q } },
            { email: { contains: options.q, mode: 'insensitive' } },
            { position: { contains: options.q, mode: 'insensitive' } },
            { company: { name: { contains: options.q, mode: 'insensitive' } } },
          ],
        }
      : {}),
  }

  const orderBy: Prisma.ContactOrderByWithRelationInput[] =
    options.sort === 'name'
      ? [{ lastName: options.dir ?? 'asc' }, { firstName: options.dir ?? 'asc' }]
      : [{ [options.sort ?? 'createdAt']: options.dir ?? 'desc' }]

  const [rows, total] = await Promise.all([
    db.contact.findMany({
      where,
      include: { company: { select: { id: true, name: true, deletedAt: true } }, source: { select: { id: true, name: true } }, responsible: responsibleSelect },
      orderBy,
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    }),
    db.contact.count({ where }),
  ])
  return { items: rows.map(contactDto), total }
}

// ─── Валидация полей контакта ───

export interface ParsedContactFields {
  phone: string | null
  phoneNormalized: string | null
  email: string | null
  emailNormalized: string | null
}

export function parseContactFields(phone?: string | null, email?: string | null): ParsedContactFields {
  let emailValue: string | null = null
  if (email && email.trim()) {
    const normalized = normalizeEmail(email)
    if (!normalized) throw errors.badRequest('Некорректный email')
    emailValue = email.trim()
  }
  const phoneNormalized = phone && phone.trim() ? normalizePhone(phone) : null
  if (phone && phone.trim() && !phoneNormalized) {
    throw errors.badRequest('Некорректный телефон. Пример: +7 912 345-67-89')
  }
  return {
    phone: phone && phone.trim() ? phone.trim() : null,
    phoneNormalized,
    email: emailValue,
    emailNormalized: emailValue ? normalizeEmail(emailValue) : null,
  }
}

// ─── Создание ───

export interface ContactData {
  firstName: string
  lastName?: string | null
  middleName?: string | null
  phone?: string | null
  email?: string | null
  companyId?: string | null
  position?: string | null
  comment?: string | null
  sourceId?: string | null
  responsibleId?: string
}

export async function createContact(actor: Actor, data: ContactData): Promise<ContactDto> {
  const organizationId = actor.organizationId
  const db = org(organizationId)

  const responsibleId = data.responsibleId ?? actor.id
  const responsible = await db.user.findFirst({ where: { id: responsibleId, isActive: true } })
  if (!responsible) throw errors.badRequest('Указанный ответственный не найден или заблокирован')

  if (data.companyId) {
    const company = await db.company.findFirst({ where: { id: data.companyId, deletedAt: null } })
    if (!company) throw errors.badRequest('Указанная компания не найдена')
  }
  if (data.sourceId) {
    const source = await db.leadSource.findFirst({ where: { id: data.sourceId } })
    if (!source) throw errors.badRequest('Указанный источник не найден')
  }

  const parsed = parseContactFields(data.phone, data.email)
  if (parsed.phoneNormalized) {
    const conflicting = await db.contact.findFirst({ where: { phoneNormalized: parsed.phoneNormalized, deletedAt: null } })
    if (conflicting) throw errors.conflict(`Контакт с таким телефоном уже существует: ${fullName(conflicting)}`)
  }

  const contact = await prisma.contact.create({
    data: {
      organizationId,
      firstName: data.firstName,
      lastName: data.lastName?.trim() || null,
      middleName: data.middleName?.trim() || null,
      phone: parsed.phone,
      phoneNormalized: parsed.phoneNormalized,
      email: parsed.email,
      emailNormalized: parsed.emailNormalized,
      companyId: data.companyId ?? null,
      position: data.position?.trim() || null,
      comment: data.comment?.trim() || null,
      sourceId: data.sourceId ?? null,
      responsibleId,
    },
    include: { company: { select: { id: true, name: true, deletedAt: true } }, source: { select: { id: true, name: true } }, responsible: responsibleSelect },
  })

  await prisma.$transaction(async (tx) => {
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.CREATED,
      entityType: EntityType.CONTACT,
      entityId: contact.id,
      newValue: fullName(contact),
    })
  })

  return contactDto(contact)
}

// ─── Редактирование ───

export interface ContactUpdateData {
  firstName?: string
  lastName?: string | null
  middleName?: string | null
  phone?: string | null
  email?: string | null
  companyId?: string | null
  position?: string | null
  comment?: string | null
  sourceId?: string | null
  responsibleId?: string
}

export async function updateContact(actor: Actor, scope: Scope, id: string, data: ContactUpdateData): Promise<ContactDto> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const target = await db.contact.findFirst({
    where: { id },
    include: { company: { select: { id: true, name: true, deletedAt: true } }, source: { select: { id: true, name: true } }, responsible: responsibleSelect },
  })
  if (!target || target.deletedAt) throw errors.notFound('Контакт не найден')
  await assertRecordVisible(actor, scope, target)

  if (data.responsibleId && data.responsibleId !== target.responsibleId) {
    const responsible = await db.user.findFirst({ where: { id: data.responsibleId, isActive: true } })
    if (!responsible) throw errors.badRequest('Указанный ответственный не найден или заблокирован')
  }
  if (data.companyId) {
    const company = await db.company.findFirst({ where: { id: data.companyId, deletedAt: null } })
    if (!company) throw errors.badRequest('Указанная компания не найдена')
  }
  if (data.sourceId) {
    const source = await db.leadSource.findFirst({ where: { id: data.sourceId } })
    if (!source) throw errors.badRequest('Указанный источник не найден')
  }

  const phoneRaw = data.phone !== undefined ? data.phone : target.phone
  const emailRaw = data.email !== undefined ? data.email : target.email
  const parsed = parseContactFields(phoneRaw, emailRaw)
  if (parsed.phoneNormalized && parsed.phoneNormalized !== target.phoneNormalized) {
    const conflicting = await db.contact.findFirst({
      where: { phoneNormalized: parsed.phoneNormalized, deletedAt: null, id: { not: id } },
    })
    if (conflicting) throw errors.conflict(`Контакт с таким телефоном уже существует: ${fullName(conflicting)}`)
  }

  const after = {
    firstName: data.firstName ?? target.firstName,
    lastName: data.lastName !== undefined ? data.lastName?.trim() || null : target.lastName,
    middleName: data.middleName !== undefined ? data.middleName?.trim() || null : target.middleName,
    phone: parsed.phone,
    phoneNormalized: parsed.phoneNormalized,
    email: parsed.email,
    emailNormalized: parsed.emailNormalized,
    companyId: data.companyId !== undefined ? data.companyId : target.companyId,
    position: data.position !== undefined ? data.position?.trim() || null : target.position,
    comment: data.comment !== undefined ? data.comment?.trim() || null : target.comment,
    sourceId: data.sourceId !== undefined ? data.sourceId : target.sourceId,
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
        entityType: EntityType.CONTACT,
        entityId: target.id,
        field: change.field,
        oldValue: change.oldValue,
        newValue: change.newValue,
      })
    }
    return tx.contact.update({
      where: { id: target.id, organizationId },
      data: after,
      include: { company: { select: { id: true, name: true, deletedAt: true } }, source: { select: { id: true, name: true } }, responsible: responsibleSelect },
    })
  })

  return contactDto(updated)
}

// ─── Мягкое удаление / восстановление ───

export async function deleteContact(actor: Actor, scope: Scope, id: string): Promise<void> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const target = await db.contact.findFirst({
    where: { id },
    include: { company: { select: { id: true, name: true, deletedAt: true } }, source: { select: { id: true, name: true } }, responsible: responsibleSelect },
  })
  if (!target || target.deletedAt) throw errors.notFound('Контакт не найден')
  await assertRecordVisible(actor, scope, target)

  await prisma.$transaction(async (tx) => {
    // Нормализованные ключи освобождаем — они освобождают уникальные ограничения
    // для будущих контактов, исходные значения остаются для восстановления.
    await tx.contact.update({
      where: { id: target.id, organizationId },
      data: { deletedAt: new Date(), phoneNormalized: null, emailNormalized: null },
    })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.DELETED,
      entityType: EntityType.CONTACT,
      entityId: target.id,
      oldValue: fullName(target),
    })
  })
}

export async function restoreContact(actor: Actor, scope: Scope, id: string): Promise<ContactDto> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const target = await db.contact.findFirst({
    where: { id },
    include: { company: { select: { id: true, name: true, deletedAt: true } }, source: { select: { id: true, name: true } }, responsible: responsibleSelect },
  })
  if (!target || !target.deletedAt) throw errors.notFound('Удалённый контакт не найден')
  await assertRecordVisible(actor, scope, target)

  const phoneNormalized = normalizePhone(target.phone)
  const emailNormalized = normalizeEmail(target.email)
  if (phoneNormalized) {
    const conflicting = await db.contact.findFirst({ where: { phoneNormalized, deletedAt: null, id: { not: id } } })
    if (conflicting) {
      throw errors.conflict(`Телефон ${target.phone} уже занят контактом ${fullName(conflicting)}. Измените телефон у активного контакта перед восстановлением`)
    }
  }

  const restored = await prisma.$transaction(async (tx) => {
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.RESTORED,
      entityType: EntityType.CONTACT,
      entityId: target.id,
      newValue: fullName(target),
    })
    return tx.contact.update({
      where: { id: target.id, organizationId },
      data: { deletedAt: null, phoneNormalized, emailNormalized },
      include: { company: { select: { id: true, name: true, deletedAt: true } }, source: { select: { id: true, name: true } }, responsible: responsibleSelect },
    })
  })
  return contactDto(restored)
}

// ─── Объединение дублей (ТЗ §6) ───

export interface MergeResult {
  primary: ContactDto
}

/**
 * Объединяет контакты: primary остаётся, merged помечается объединённым.
 * Правило переноса данных: пустые поля primary заполняются из merged,
 * телефон/email primary сохраняются. Связанные лиды, сделки и дела
 * перепривязываются к primary. Операция атомарна.
 */
export async function mergeContacts(actor: Actor, scope: Scope, primaryId: string, mergedId: string): Promise<MergeResult> {
  const organizationId = actor.organizationId
  const db = org(organizationId)

  if (primaryId === mergedId) throw errors.badRequest('Нельзя объединить контакт с самим собой')

  const [primary, merged] = await Promise.all([
    db.contact.findFirst({
      where: { id: primaryId },
      include: { company: { select: { id: true, name: true, deletedAt: true } }, source: { select: { id: true, name: true } }, responsible: responsibleSelect },
    }),
    db.contact.findFirst({ where: { id: mergedId } }),
  ])
  if (!primary || primary.deletedAt) throw errors.notFound('Основной контакт не найден')
  if (!merged || merged.deletedAt || merged.mergedIntoId) throw errors.notFound('Объединяемый контакт не найден (уже удалён или объединён)')
  await assertRecordVisible(actor, scope, primary)
  await assertRecordVisible(actor, scope, merged)

  const result = await prisma.$transaction(async (tx) => {
    // 1. Связанные сущности -> primary
    await tx.lead.updateMany({ where: { contactId: merged.id, organizationId }, data: { contactId: primary.id } })
    await tx.deal.updateMany({ where: { contactId: merged.id, organizationId }, data: { contactId: primary.id } })
    await tx.activity.updateMany({ where: { contactId: merged.id, organizationId }, data: { contactId: primary.id } })
    await tx.comment.updateMany({
      where: { entityType: 'CONTACT', entityId: merged.id, organizationId },
      data: { entityId: primary.id },
    })
    await tx.attachment.updateMany({
      where: { entityType: 'CONTACT', entityId: merged.id, organizationId },
      data: { entityId: primary.id },
    })
    // Дубли, ранее объединённые в merged, перепривязываются к primary
    await tx.contact.updateMany({
      where: { mergedIntoId: merged.id, organizationId },
      data: { mergedIntoId: primary.id },
    })

    // 2. Заполнение пустых полей primary данными merged
    const patch: Prisma.ContactUpdateInput = {}
    const filled: string[] = []
    if (!primary.phone && merged.phone) {
      patch.phone = merged.phone
      patch.phoneNormalized = normalizePhone(merged.phone)
      filled.push('телефон')
    }
    if (!primary.email && merged.email) {
      patch.email = merged.email
      patch.emailNormalized = normalizeEmail(merged.email)
      filled.push('email')
    }
    if (!primary.companyId && merged.companyId) {
      patch.company = { connect: { id: merged.companyId } }
      filled.push('компания')
    }
    if (!primary.position && merged.position) {
      patch.position = merged.position
      filled.push('должность')
    }
    if (!primary.comment && merged.comment) {
      patch.comment = merged.comment
      filled.push('комментарий')
    }
    if (!primary.sourceId && merged.sourceId) {
      patch.source = { connect: { id: merged.sourceId } }
      filled.push('источник')
    }
    if (!primary.middleName && merged.middleName) {
      patch.middleName = merged.middleName
      filled.push('отчество')
    }

    const updatedPrimary = await tx.contact.update({
      where: { id: primary.id, organizationId },
      data: patch,
      include: { company: { select: { id: true, name: true, deletedAt: true } }, source: { select: { id: true, name: true } }, responsible: responsibleSelect },
    })

    // 3. merged скрывается и остаётся связанным с primary для истории
    await tx.contact.update({
      where: { id: merged.id, organizationId },
      data: {
        deletedAt: new Date(),
        mergedIntoId: primary.id,
        phone: null,
        phoneNormalized: null,
        email: null,
        emailNormalized: null,
      },
    })

    // 4. Фиксация объединения
    await tx.contactMerge.create({
      data: { organizationId, primaryId: primary.id, mergedId: merged.id, createdBy: actor.id },
    })

    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.MERGED,
      entityType: EntityType.CONTACT,
      entityId: primary.id,
      oldValue: fullName(merged),
      newValue: fullName(primary),
    })
    for (const field of filled) {
      await writeAudit(tx, {
        organizationId,
        actorUserId: actor.id,
        action: AuditAction.UPDATED,
        entityType: EntityType.CONTACT,
        entityId: primary.id,
        field: `перенос из объединённого`,
        oldValue: null,
        newValue: field,
      })
    }
    return updatedPrimary
  })

  return { primary: contactDto(result) }
}

// ─── Экспорт (ТЗ §13.3: contacts.export) ───

export interface ExportContactsOptions {
  q?: string
  companyId?: string
  responsibleId?: string
  sourceId?: string
}

export async function contactsForExport(actor: Actor, options: ExportContactsOptions): Promise<ContactWithRelations[]> {
  const db = org(actor.organizationId)
  const scope = await scopeFor(actor, 'contacts')
  const responsibleIds = await responsibleFilter(actor, scope)

  const where: Prisma.ContactWhereInput = {
    deletedAt: null,
    mergedIntoId: null,
    ...(responsibleIds !== undefined
      ? { responsibleId: typeof responsibleIds === 'string' ? responsibleIds : { in: responsibleIds } }
      : {}),
    ...(options.responsibleId ? { responsibleId: options.responsibleId } : {}),
    ...(options.companyId && options.companyId !== 'none' ? { companyId: options.companyId } : {}),
    ...(options.sourceId ? { sourceId: options.sourceId } : {}),
    ...(options.q
      ? {
          OR: [
            { firstName: { contains: options.q, mode: 'insensitive' } },
            { lastName: { contains: options.q, mode: 'insensitive' } },
            { phone: { contains: options.q } },
            { email: { contains: options.q, mode: 'insensitive' } },
            { company: { name: { contains: options.q, mode: 'insensitive' } } },
          ],
        }
      : {}),
  }
  return db.contact.findMany({
    where,
    include: { company: { select: { id: true, name: true, deletedAt: true } }, source: { select: { id: true, name: true } }, responsible: responsibleSelect },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    take: 50000,
  })
}
