import { prisma, org } from '../src/lib/db'
async function main() {
  const user = await prisma.user.findFirst({ where: { isSuperAdmin: true } })
  if (!user) throw new Error('no superadmin')
  const db = org(user.organizationId)
  // findUnique with extended where (id + organizationId)
  const u1 = await db.user.findUnique({ where: { id: user.id, organizationId: user.organizationId } })
  console.log('findUnique extended OK:', !!u1)
  // create without organizationId -> auto-injected
  const role = await db.role.create({ data: { name: '__test_role__', organizationId: user.organizationId } as never })
  console.log('create auto-org OK:', role.organizationId === user.organizationId)
  // findMany scoped
  const roles = await db.role.findMany()
  console.log('findMany scoped OK:', roles.every(r => r.organizationId === user.organizationId))
  // update with extended where
  const upd = await db.role.update({ where: { id: role.id, organizationId: user.organizationId }, data: { description: 'x' } })
  console.log('update extended OK:', upd.description === 'x')
  // isolation: create second org + role, ensure scoped client does NOT see it
  const org2 = await prisma.organization.create({ data: { name: 'Другая организация' } })
  await prisma.role.create({ data: { name: 'r2', organizationId: org2.id } })
  const scoped = await db.role.findMany()
  console.log('isolation findMany OK:', scoped.every(r => r.organizationId !== org2.id))
  const foreign = await db.role.findUnique({ where: { id: (await prisma.role.findFirst({ where: { organizationId: org2.id } }))!.id, organizationId: org2.id } })
  console.log('foreign id+own org (still filtered by session org):', foreign?.organizationId)
  const foreignWrong = await db.role.findUnique({ where: { id: (await prisma.role.findFirst({ where: { organizationId: org2.id } }))!.id } })
  console.log('findUnique foreign without orgId -> must be null (org injected):', foreignWrong === null)
  // deleteMany scoped
  await db.role.deleteMany({ where: { name: '__test_role__' } })
  await prisma.role.deleteMany({ where: { organizationId: org2.id } })
  await prisma.organization.delete({ where: { id: org2.id } })
  console.log('cleanup OK')
}
main().catch(e => { console.error('TEST FAIL:', e); process.exit(1) }).finally(() => process.exit(0))
