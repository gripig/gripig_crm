// Normalization of phones and emails — used for deduplication and validation.

export function normalizePhone(raw?: string | null): string | null {
  if (!raw) return null
  const digits = raw.replace(/\D/g, '')
  if (!digits) return null
  let normalized = digits
  // Russian formats: +7 XXX XXX-XX-XX, 8 XXX ..., 9XX XXX-XX-XX (10 digits)
  if (digits.length === 11 && (digits.startsWith('7') || digits.startsWith('8'))) {
    normalized = '7' + digits.slice(1)
  } else if (digits.length === 10 && digits.startsWith('9')) {
    normalized = '7' + digits
  }
  if (normalized.length < 10 || normalized.length > 15) return null
  return '+' + normalized
}

export function isValidEmail(raw?: string | null): boolean {
  if (!raw) return false
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw.trim())
}

export function normalizeEmail(raw?: string | null): string | null {
  if (!raw) return null
  const value = raw.trim().toLowerCase()
  return isValidEmail(value) ? value : null
}

export function fullName(user: { firstName: string; lastName?: string | null; middleName?: string | null }): string {
  const parts: string[] = []
  if (user.lastName) parts.push(user.lastName)
  parts.push(user.firstName)
  if (user.middleName) parts.push(user.middleName)
  return parts.join(' ')
}

export function shortName(user: { firstName: string; lastName?: string | null }): string {
  if (user.lastName) return `${user.lastName} ${user.firstName.charAt(0)}.`
  return user.firstName
}

export function initials(user: { firstName: string; lastName?: string | null }): string {
  const a = (user.firstName || ' ').charAt(0)
  const b = (user.lastName || ' ').charAt(0)
  return (a + b).toUpperCase() || '?'
}
