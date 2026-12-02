// Password hashing and generation — standalone module without Next.js dependencies,
// so it works both in the API (src/lib/auth.ts re-exports it) and in CLI scripts
// (docker cli image installs no Next.js packages).
import { randomBytes } from 'crypto'
import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2'

// Argon2id, OWASP parameters (m=19 MiB, t=2, p=1)
const ARGON_OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 }

export const hashPassword = (password: string) => argonHash(password, ARGON_OPTIONS)
export const verifyPassword = (hashValue: string, password: string) => argonVerify(hashValue, password)

export function generatePassword(length = 12): string {
  const alphabet = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%'
  let out = ''
  const random = randomBytes(length)
  for (let i = 0; i < length; i++) out += alphabet[random[i] % alphabet.length]
  // guarantee at least one digit and one special character
  if (!/[0-9]/.test(out)) out = out.slice(0, -2) + '9' + out.slice(-1)
  if (!/[!@#$%]/.test(out)) out = out.slice(0, -1) + '!'
  return out
}
