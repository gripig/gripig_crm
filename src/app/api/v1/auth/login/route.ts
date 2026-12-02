import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { errorResponse } from '@/lib/api'
import { errors } from '@/lib/errors'
import {
  cleanupExpiredSessions,
  clientIp,
  createSession,
  ensureCsrf,
  setSessionCookie,
  verifyPassword,
} from '@/lib/auth'
import { getPermissions, grantsForUi } from '@/lib/permissions'
import { clearLoginFailures, isLoginLocked, loginKey, recordLoginFailure } from '@/lib/rate-limit'
import { AuditAction, writeAudit } from '@/lib/audit'
import { userDto } from '@/modules/users/service'

const loginSchema = z.object({
  email: z.string().trim().min(1, 'Укажите email').max(200),
  password: z.string().min(1, 'Укажите пароль').max(200),
})

export async function POST(req: NextRequest) {
  try {
    const text = await req.text().catch(() => '')
    let raw: unknown = {}
    if (text) {
      try {
        raw = JSON.parse(text)
      } catch {
        throw errors.badRequest('Некорректный JSON в запросе')
      }
    }
    const parsed = loginSchema.safeParse(raw)
    if (!parsed.success) throw errors.badRequest('Укажите email и пароль')

    const ip = clientIp(req)
    const key = loginKey(parsed.data.email, ip)

    // Защита от перебора паролей (ТЗ §19): 5 неудач за 15 минут -> пауза 15 минут
    if (isLoginLocked(key)) {
      await prisma.loginAttempt.create({
        data: { email: parsed.data.email.slice(0, 200), ip, success: false },
      })
      throw errors.rateLimited('Слишком много неудачных попыток входа. Попробуйте через 15 минут')
    }

    const user = await prisma.user.findUnique({
      where: { email: parsed.data.email.trim().toLowerCase() },
    })
    const passwordOk = user ? await verifyPassword(user.passwordHash, parsed.data.password) : false

    if (!user || !passwordOk) {
      recordLoginFailure(key)
      await prisma.loginAttempt.create({
        data: { email: parsed.data.email.slice(0, 200), ip, success: false },
      })
      if (user) {
        await writeAudit(prisma, {
          organizationId: user.organizationId,
          actorUserId: user.id,
          action: AuditAction.LOGIN_FAILED,
          ip,
        })
      }
      // Единое сообщение — не раскрываем, существует ли учётная запись
      throw errors.unauthorized('Неверный email или пароль')
    }

    if (!user.isActive) {
      throw errors.forbidden('Учётная запись заблокирована. Обратитесь к администратору')
    }

    clearLoginFailures(key)
    await prisma.loginAttempt.create({ data: { email: user.email, ip, success: true } })
    await cleanupExpiredSessions()

    const token = await createSession(req, user)
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } })

    const permissions = await getPermissions(user.organizationId, user.id)
    await writeAudit(prisma, {
      organizationId: user.organizationId,
      actorUserId: user.id,
      action: AuditAction.LOGGED_IN,
      ip,
    })

    const response = NextResponse.json({
      user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, isSuperAdmin: user.isSuperAdmin, mustChangePassword: user.mustChangePassword },
      mustChangePassword: user.mustChangePassword,
      grants: grantsForUi(permissions),
    })
    setSessionCookie(response, req, token, 12 * 60 * 60)
    ensureCsrf(response, req)
    return response
  } catch (error) {
    return errorResponse(error)
  }
}
