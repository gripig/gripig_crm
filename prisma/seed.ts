/**
 * Идемпотентный seed: справочники первой организации.
 * Запускается автоматически при начальной загрузке (bun run db:push).
 */
import { LeadStatusKind, Scope, StageKind, PrismaClient } from '@prisma/client'
import { hashPassword } from '../src/lib/auth'

const prisma: PrismaClient = new PrismaClient()

async function main() {
  let organization = await prisma.organization.findFirst()
  if (!organization) {
    organization = await prisma.organization.create({ data: { name: 'Наша компания' } })
    console.log('[seed] организация создана:', organization.name)
  }

  // ─── Этапы лидов (8 стандартных из ТЗ §8.2) ───
  const leadStatuses: { name: string; color: string; kind: LeadStatusKind; isInitial?: boolean; sortOrder: number }[] = [
    { name: 'Новый', color: '#94a3b8', kind: LeadStatusKind.OPEN, isInitial: true, sortOrder: 1 },
    { name: 'В работе', color: '#f59e0b', kind: LeadStatusKind.OPEN, sortOrder: 2 },
    { name: 'Ожидает ответа', color: '#a78bfa', kind: LeadStatusKind.OPEN, sortOrder: 3 },
    { name: 'Связались', color: '#14b8a6', kind: LeadStatusKind.OPEN, sortOrder: 4 },
    { name: 'Квалифицирован', color: '#0ea5e9', kind: LeadStatusKind.OPEN, sortOrder: 5 },
    { name: 'Нецелевой', color: '#fb923c', kind: LeadStatusKind.LOST, sortOrder: 6 },
    { name: 'Спам', color: '#ef4444', kind: LeadStatusKind.LOST, sortOrder: 7 },
    { name: 'Конвертирован', color: '#22c55e', kind: LeadStatusKind.CONVERTED, sortOrder: 8 },
  ]
  for (const status of leadStatuses) {
    await prisma.leadStatus.upsert({
      where: { organizationId_name: { organizationId: organization.id, name: status.name } },
      update: {},
      create: { ...status, organizationId: organization.id },
    })
  }

  // ─── Воронка по умолчанию ───
  const pipeline = await prisma.salesPipeline.upsert({
    where: { organizationId_name: { organizationId: organization.id, name: 'Основная воронка' } },
    update: {},
    create: { organizationId: organization.id, name: 'Основная воронка', isDefault: true, sortOrder: 1 },
  })
  const stages: { name: string; color: string; kind: StageKind; sortOrder: number }[] = [
    { name: 'Новая', color: '#94a3b8', kind: StageKind.OPEN, sortOrder: 1 },
    { name: 'Квалификация', color: '#f59e0b', kind: StageKind.OPEN, sortOrder: 2 },
    { name: 'Предложение', color: '#a78bfa', kind: StageKind.OPEN, sortOrder: 3 },
    { name: 'Переговоры', color: '#0ea5e9', kind: StageKind.OPEN, sortOrder: 4 },
    { name: 'Успешно', color: '#22c55e', kind: StageKind.WON, sortOrder: 5 },
    { name: 'Проиграна', color: '#ef4444', kind: StageKind.LOST, sortOrder: 6 },
  ]
  for (const stage of stages) {
    await prisma.salesPipelineStage.upsert({
      where: { pipelineId_name: { pipelineId: pipeline.id, name: stage.name } },
      update: {},
      create: { ...stage, organizationId: organization.id, pipelineId: pipeline.id },
    })
  }

  // ─── Типы дел (ТЗ §11) ───
  const activityTypes = [
    { code: 'call', name: 'Звонок' },
    { code: 'meeting', name: 'Встреча' },
    { code: 'task', name: 'Задача' },
    { code: 'reminder', name: 'Напоминание' },
    { code: 'email', name: 'Электронное письмо' },
    { code: 'other', name: 'Другое' },
  ]
  for (const type of activityTypes) {
    await prisma.activityType.upsert({
      where: { organizationId_code: { organizationId: organization.id, code: type.code } },
      update: {},
      create: { ...type, organizationId: organization.id },
    })
  }

  // ─── Источники ───
  const sources = [
    { name: 'Ручной ввод', isSystem: true },
    { name: 'Сайт', isSystem: true },
    { name: 'API', isSystem: true },
  ]
  for (const source of sources) {
    await prisma.leadSource.upsert({
      where: { organizationId_name: { organizationId: organization.id, name: source.name } },
      update: {},
      create: { ...source, organizationId: organization.id },
    })
  }

  // ─── Причины отказа ───
  const lossReasons = ['Дорого', 'Ушёл к конкуренту', 'Нет потребности', 'Недоступен', 'Другое']
  for (const name of lossReasons) {
    await prisma.lossReason.upsert({
      where: { organizationId_name: { organizationId: organization.id, name } },
      update: {},
      create: { name, organizationId: organization.id },
    })
  }

  // ─── Стартовые роли (ТЗ §13.2, примеры) ───
  const biz = ['view', 'create', 'update', 'import', 'export', 'bulk', 'reassign']
  const bizModules = ['contacts', 'companies', 'leads', 'deals', 'activities']

  const roleDefs = [
    {
      name: 'Менеджер',
      description: 'Работа с клиентами: свои записи',
      rows: [
        ...bizModules.flatMap((m) => biz.map((a) => ({ module: m, action: a, allowed: true, scope: Scope.OWN }))),
        { module: 'leads', action: 'delete', allowed: true, scope: Scope.OWN },
        { module: 'calendar', action: 'view', allowed: true, scope: Scope.OWN },
        { module: 'pipelines', action: 'view', allowed: true, scope: null },
      ],
    },
    {
      name: 'Руководитель отдела',
      description: 'Полный доступ к записям подразделения',
      rows: [
        ...bizModules.flatMap((m) =>
          [...biz, 'delete'].map((a) => ({ module: m, action: a, allowed: true, scope: Scope.DEPARTMENT })),
        ),
        { module: 'calendar', action: 'view', allowed: true, scope: Scope.DEPARTMENT },
        { module: 'pipelines', action: 'view', allowed: true, scope: null },
      ],
    },
    {
      name: 'Наблюдатель',
      description: 'Только просмотр всех записей',
      rows: [
        ...bizModules.map((m) => ({ module: m, action: 'view', allowed: true, scope: Scope.ALL })),
        { module: 'calendar', action: 'view', allowed: true, scope: Scope.ALL },
        { module: 'pipelines', action: 'view', allowed: true, scope: null },
      ],
    },
  ]
  for (const def of roleDefs) {
    const role = await prisma.role.upsert({
      where: { organizationId_name: { organizationId: organization.id, name: def.name } },
      update: {},
      create: { name: def.name, description: def.description, organizationId: organization.id },
    })
    for (const row of def.rows) {
      await prisma.rolePermission.upsert({
        where: { roleId_module_action: { roleId: role.id, module: row.module, action: row.action } },
        update: { allowed: row.allowed, scope: row.scope },
        create: { roleId: role.id, module: row.module, action: row.action, allowed: row.allowed, scope: row.scope },
      })
    }
  }

  // ─── Суперадминистратор (только если пользователей нет) ───
  const userCount = await prisma.user.count()
  if (userCount === 0) {
    const email = process.env.SUPERADMIN_EMAIL ?? 'admin@crm.local'
    const password = process.env.SUPERADMIN_PASSWORD ?? 'CRM-admin-2026!'
    await prisma.user.create({
      data: {
        organizationId: organization.id,
        email,
        passwordHash: await hashPassword(password),
        firstName: 'Суперадминистратор',
        isSuperAdmin: true,
      },
    })
    console.log(`[seed] суперадминистратор создан: ${email}`)
  }

  console.log('[seed] готово: справочники, воронка, роли, статусы лидов на месте')
}

main()
  .catch((e) => {
    console.error('[seed] ошибка:', e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
