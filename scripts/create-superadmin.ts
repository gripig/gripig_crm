/**
 * CLI для безопасного создания суперадминистратора (ТЗ §13).
 * Публичной регистрации нет — учётная запись создаётся только этой командой.
 *
 * Использование:
 *   bun scripts/create-superadmin.ts --email admin@example.com --password "..." [--first-name Имя] [--org "Название"]
 *   или через переменные окружения SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD (только если пользователь ещё не создан).
 */
import { PrismaClient } from '@prisma/client'
import { hashPassword, generatePassword } from '../src/lib/password'

const prisma = new PrismaClient()

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  if (index === -1) return undefined
  return process.argv[index + 1]
}

async function main() {
  const email = arg('email') ?? process.env.SUPERADMIN_EMAIL
  const password = arg('password') ?? process.env.SUPERADMIN_PASSWORD
  const firstName = arg('first-name') ?? 'Суперадминистратор'
  const orgName = arg('org') ?? 'Наша компания'

  if (!email || !/.+@.+\..+/.test(email)) {
    console.error('Ошибка: укажите корректный email (--email)')
    process.exit(1)
  }
  let pwd = password
  if (!pwd) {
    pwd = generatePassword()
    console.log('Пароль не передан — сгенерирован автоматически (будет показан один раз ниже).')
  }
  if (pwd.length < 8) {
    console.error('Ошибка: пароль должен быть не короче 8 символов')
    process.exit(1)
  }

  let organization = await prisma.organization.findFirst()
  if (!organization) {
    organization = await prisma.organization.create({ data: { name: orgName } })
    console.log(`Создана организация: ${organization.name}`)
  }

  const existing = await prisma.user.findUnique({ where: { email } })
  if (existing) {
    console.error(`Ошибка: пользователь с email ${email} уже существует`)
    process.exit(1)
  }

  const user = await prisma.user.create({
    data: {
      organizationId: organization.id,
      email,
      passwordHash: await hashPassword(pwd),
      firstName,
      isSuperAdmin: true,
    },
  })

  console.log('Суперадминистратор создан:')
  console.log(`  Email: ${user.email}`)
  console.log(`  Пароль: ${pwd}`)
  console.log('Сохраните пароль в надёжном месте — он больше не показывается.')
}

main()
  .catch((e) => {
    console.error('Ошибка:', e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
