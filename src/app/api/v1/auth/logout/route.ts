import { prisma } from '@/lib/db'
import { defineRoute } from '@/lib/api'
import { revokeSessionByToken } from '@/lib/auth'
import { AuditAction, writeAudit } from '@/lib/audit'

export const POST = defineRoute({}, async ({ req, session }) => {
  const token = req.cookies.get('crm_session')?.value
  if (token) await revokeSessionByToken(token)
  await writeAudit(prisma, {
    organizationId: session.user.organizationId,
    actorUserId: session.user.id,
    action: AuditAction.LOGGED_OUT,
  })
  return { ok: true }
})
