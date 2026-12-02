import type { Prisma, EntityType } from '@prisma/client'
import { prisma, org } from '@/lib/db'
import { errors } from '@/lib/errors'
import { AuditAction, writeAudit } from '@/lib/audit'
import type { SessionContext } from '@/lib/auth'
import { fullName } from '@/lib/phone'

// Комментарии к карточкам сущностей (ТЗ §8.3: комментарии в карточке лида)

type Actor = SessionContext['user']

interface CommentRecord {
  id: string
  body: string
  entityType: EntityType
  entityId: string
  authorId: string
  authorName: string
  createdAt: string
  updatedAt: string
  isMine: boolean
}

function toDto(comment: Prisma.CommentGetPayload<{ include: { author: { select: { firstName: true; lastName: true } } } }>): CommentRecord {
  return {
    id: comment.id,
    body: comment.body,
    entityType: comment.entityType,
    entityId: comment.entityId,
    authorId: comment.authorId,
    authorName: fullName(comment.author),
    createdAt: comment.createdAt.toISOString(),
    updatedAt: comment.updatedAt.toISOString(),
    isMine: false,
  }
}

export async function listComments(organizationId: string, entityType: EntityType, entityId: string): Promise<CommentRecord[]> {
  const db = org(organizationId)
  const comments = await db.comment.findMany({
    where: { entityType, entityId, deletedAt: null },
    orderBy: { createdAt: 'asc' },
    include: { author: { select: { firstName: true, lastName: true } } },
    take: 200,
  })
  return comments.map(toDto)
}

type OrgClient = ReturnType<typeof org>
async function findTargetRecord(db: OrgClient, entityType: EntityType, entityId: string) {
  switch (entityType) {
    case 'LEAD':
      return db.lead.findFirst({ where: { id: entityId, deletedAt: null } })
    case 'DEAL':
      return db.deal.findFirst({ where: { id: entityId, deletedAt: null } })
    case 'CONTACT':
      return db.contact.findFirst({ where: { id: entityId, deletedAt: null, mergedIntoId: null } })
    case 'COMPANY':
      return db.company.findFirst({ where: { id: entityId, deletedAt: null } })
  }
}

export async function addComment(actor: Actor, entityType: EntityType, entityId: string, body: string): Promise<CommentRecord> {
  const organizationId = actor.organizationId
  const db = org(organizationId)

  // Запись должна существовать; проверка области видимости выполняется в маршруте
  const exists = await findTargetRecord(db, entityType, entityId)
  if (!exists) throw errors.notFound('Запись для комментария не найдена')

  const comment = await prisma.$transaction(async (tx) => {
    const created = await tx.comment.create({
      data: { organizationId, authorId: actor.id, entityType, entityId, body },
      include: { author: { select: { firstName: true, lastName: true } } },
    })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.COMMENT_ADDED,
      entityType,
      entityId,
      newValue: body.slice(0, 200),
    })
    return created
  })
  return { ...toDto(comment), isMine: true }
}

export async function updateComment(actor: Actor, id: string, body: string): Promise<CommentRecord> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const target = await db.comment.findFirst({ where: { id, deletedAt: null } })
  if (!target) throw errors.notFound('Комментарий не найден')
  if (target.authorId !== actor.id && !actor.isSuperAdmin) {
    throw errors.forbidden('Редактировать можно только свои комментарии')
  }

  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.comment.update({
      where: { id, organizationId },
      data: { body },
      include: { author: { select: { firstName: true, lastName: true } } },
    })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.COMMENT_UPDATED,
      entityType: target.entityType,
      entityId: target.entityId,
      field: target.id,
      oldValue: target.body.slice(0, 200),
      newValue: body.slice(0, 200),
    })
    return result
  })
  return toDto(updated)
}

export async function deleteComment(actor: Actor, id: string): Promise<void> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const target = await db.comment.findFirst({ where: { id, deletedAt: null } })
  if (!target) throw errors.notFound('Комментарий не найден')
  if (target.authorId !== actor.id && !actor.isSuperAdmin) {
    throw errors.forbidden('Удалять можно только свои комментарии')
  }

  await prisma.$transaction(async (tx) => {
    await tx.comment.update({ where: { id, organizationId }, data: { deletedAt: new Date() } })
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.COMMENT_DELETED,
      entityType: target.entityType,
      entityId: target.entityId,
      field: target.id,
      oldValue: target.body.slice(0, 200),
    })
  })
}
