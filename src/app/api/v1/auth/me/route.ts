import { org } from '@/lib/db'
import { defineRoute } from '@/lib/api'
import { getPermissions, grantsForUi } from '@/lib/permissions'
import { organizationDto } from '@/modules/settings/service'
import { userDto } from '@/modules/users/service'

export const GET = defineRoute({}, async ({ session }) => {
  const db = org(session.user.organizationId)
  const user = await db.user.findFirst({
    where: { id: session.user.id },
    include: { roles: { include: { role: true } }, department: true },
  })
  const permissions = await getPermissions(session.user.organizationId, session.user.id)
  return {
    user: user ? userDto(user) : userDto({ ...session.user, roles: [], department: null }),
    organization: organizationDto(session.organization),
    grants: grantsForUi(permissions),
  }
})
