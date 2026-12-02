import { z } from 'zod'
import { prisma } from '@/lib/db'
import { defineRoute, passwordSchema } from '@/lib/api'
import { errors } from '@/lib/errors'
import { hashPassword, revokeAllSessions, verifyPassword } from '@/lib/auth'
import { AuditAction, writeAudit } from '@/lib/audit'

const schema = z.object({
  current: z.string().min(1, 'Укажите текущий пароль'),
  next: passwordSchema,
})

export const POST = defineRoute({ body: schema }, async ({ session, body }) => {
  const user = session.user
  const ok = await verifyPassword(user.passwordHash, body.current)
  if (!ok) throw errors.badRequest('Текущий пароль указан неверно')

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id, organizationId: user.organizationId },
      data: { passwordHash: await hashPassword(body.next), mustChangePassword: false },
    })
    // Завершаем все прочие сессии после смены пароля
    await tx.session.updateMany({
      where: { userId: user.id, revokedAt: null, id: { not: session.session.id } },
      data: { revokedAt: new Date() },
    })
    await writeAudit(tx, {
      organizationId: user.organizationId,
      actorUserId: user.id,
      action: AuditAction.PASSWORD_CHANGED,
      entityId: user.id,
    })
  })

  return { ok: true }
})
