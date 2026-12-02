import { createHash, randomBytes } from 'crypto'
import type { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'
import type { Organization, Session, User } from '@prisma/client'
import { prisma } from './db'
import { env } from './env'
import { errors } from './errors'

// ─── Password hashing (Argon2id, OWASP parameters) — implementation in ./password ───
export { hashPassword, verifyPassword, generatePassword } from './password'

// ─── Tokens ───

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url')
}

// ─── Cookies ───

export const SESSION_COOKIE = 'crm_session'
export const CSRF_COOKIE = 'crm_csrf'

const SESSION_TTL_MS = 12 * 60 * 60 * 1000 // 12 hours, sliding
const SESSION_MAX_MS = 7 * 24 * 60 * 60 * 1000 // 7 days absolute

export function clientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0].trim()
  return req.headers.get('x-real-ip') ?? 'unknown'
}

function isSecureRequest(req: NextRequest): boolean {
  return (req.headers.get('x-forwarded-proto') ?? '').includes('https')
}

function baseCookie(req: NextRequest) {
  return {
    httpOnly: false,
    sameSite: 'lax' as const,
    path: '/',
    secure: isSecureRequest(req),
  }
}

export function setSessionCookie(res: NextResponse, req: NextRequest, token: string, maxAgeSeconds: number): void {
  res.cookies.set(SESSION_COOKIE, token, { ...baseCookie(req), httpOnly: true, maxAge: maxAgeSeconds })
}

export function setCsrfCookie(res: NextResponse, req: NextRequest, value: string): void {
  res.cookies.set(CSRF_COOKIE, value, { ...baseCookie(req), httpOnly: false, maxAge: SESSION_MAX_MS / 1000 })
}

// ─── Sessions ───

export interface SessionContext {
  user: User
  session: Session
  organization: Organization
  /** true when the sliding window has been extended and the cookie must be re-sent */
  renewed: boolean
}

export async function createSession(req: NextRequest, user: Pick<User, 'id' | 'organizationId'>): Promise<string> {
  const token = generateToken()
  const now = Date.now()
  await prisma.session.create({
    data: {
      organizationId: user.organizationId,
      userId: user.id,
      tokenHash: sha256(token),
      expiresAt: new Date(now + SESSION_TTL_MS),
      absoluteExpiresAt: new Date(now + SESSION_MAX_MS),
      ip: clientIp(req),
      userAgent: req.headers.get('user-agent')?.slice(0, 300) ?? null,
    },
  })
  return token
}

export async function resolveSession(req: NextRequest): Promise<SessionContext | null> {
  const token = req.cookies.get(SESSION_COOKIE)?.value
  if (!token) return null

  const session = await prisma.session.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: true },
  })
  if (!session || session.revokedAt) return null

  const now = Date.now()
  if (session.expiresAt.getTime() < now || session.absoluteExpiresAt.getTime() < now) return null
  if (!session.user.isActive) return null

  let renewed = false
  const remaining = session.expiresAt.getTime() - now
  if (remaining < SESSION_TTL_MS / 2) {
    const next = new Date(Math.min(now + SESSION_TTL_MS, session.absoluteExpiresAt.getTime()))
    await prisma.session.update({ where: { id: session.id }, data: { expiresAt: next } })
    session.expiresAt = next
    renewed = true
  }

  const organization = await prisma.organization.findUnique({ where: { id: session.organizationId } })
  if (!organization) return null

  return { user: session.user, session, organization, renewed }
}

export function renewSessionCookie(res: NextResponse, req: NextRequest, ctx: SessionContext): void {
  if (!ctx.renewed) return
  const maxAge = Math.max(60, Math.floor((ctx.session.expiresAt.getTime() - Date.now()) / 1000))
  const token = req.cookies.get(SESSION_COOKIE)?.value
  if (token) setSessionCookie(res, req, token, maxAge)
}

export function ensureCsrf(res: NextResponse, req: NextRequest): void {
  const existing = req.cookies.get(CSRF_COOKIE)?.value
  if (!existing) {
    setCsrfCookie(res, req, generateToken(24))
  }
}

export function verifyCsrf(req: NextRequest): void {
  const cookieValue = req.cookies.get(CSRF_COOKIE)?.value
  const headerValue = req.headers.get('x-csrf-token')
  if (!cookieValue || !headerValue || cookieValue !== headerValue) {
    throw errors.forbidden('Недействительный CSRF-токен. Обновите страницу и повторите')
  }
}

export async function revokeSessionByToken(token: string): Promise<void> {
  await prisma.session.updateMany({
    where: { tokenHash: sha256(token), revokedAt: null },
    data: { revokedAt: new Date() },
  })
}

export async function revokeAllSessions(userId: string, exceptSessionId?: string): Promise<number> {
  const result = await prisma.session.updateMany({
    where: {
      userId,
      revokedAt: null,
      ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
    },
    data: { revokedAt: new Date() },
  })
  return result.count
}

export async function cleanupExpiredSessions(): Promise<void> {
  // Opportunistic cleanup on login: remove sessions that ended long ago.
  await prisma.session.deleteMany({
    where: { absoluteExpiresAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
  })
}

// ─── Secret ───

export function hmacSecret(): string {
  return env.SESSION_SECRET
}
