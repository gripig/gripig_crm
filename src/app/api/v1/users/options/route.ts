import { org } from '@/lib/db'
import { defineRoute } from '@/lib/api'
import { fullName } from '@/lib/phone'

// Краткий список активных сотрудников для выбора ответственного и фильтров.
// Доступен любому аутентифицированному пользователю: имена коллег — рабочие данные CRM,
// права пользователей (управление) не раскрываются.
export const GET = defineRoute({ auth: true }, async ({ session }) => {
  const db = org(session.user.organizationId)
  const users = await db.user.findMany({
    where: { isActive: true },
    select: { id: true, firstName: true, lastName: true, middleName: true, email: true, departmentId: true },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    take: 500,
  })
  return {
    items: users.map((u) => ({ id: u.id, name: fullName(u), email: u.email, departmentId: u.departmentId })),
  }
})
