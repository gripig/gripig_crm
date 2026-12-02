/** Временная проверка содержимого БД (dev). */
import { PrismaClient } from '@prisma/client'

const p = new PrismaClient()

const users = await p.user.findMany({ select: { email: true, firstName: true, isSuperAdmin: true } })
console.log('Пользователи:', JSON.stringify(users))
const roles = await p.role.findMany({ select: { name: true } })
console.log('Роли:', roles.map((r) => r.name).join(', '))
const ls = await p.leadStatus.count()
const st = await p.salesPipelineStage.count()
const depts = await p.department.count()
console.log('Статусов лидов:', ls, '| Этапов воронки:', st, '| Отделов:', depts)
await p.$disconnect()
