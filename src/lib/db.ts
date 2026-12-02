import { PrismaClient } from '@prisma/client'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: ['warn', 'error'],
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma

/**
 * Models that carry organizationId and are therefore auto-scoped by the
 * tenant extension below. `Organization` itself and pre-auth `LoginAttempt`
 * are not scoped.
 */
export const ORG_MODELS = new Set([
  'User',
  'Session',
  'Department',
  'Role',
  'LeadSource',
  'Company',
  'Contact',
  'ContactMerge',
  'LeadStatus',
  'Lead',
  'SalesPipeline',
  'SalesPipelineStage',
  'LossReason',
  'Deal',
  'ActivityType',
  'Activity',
  'Comment',
  'Attachment',
  'Notification',
  'AuditLog',
  'ApiKey',
  'IntegrationLog',
  'IntegrationIdempotency',
  'ContactImport',
  'CustomField',
  'CustomFieldOption',
  'CustomFieldValue',
])

 

function injectOrg(model: string | undefined, operation: string, args: any, orgId: string): any {
  if (!model || !ORG_MODELS.has(model)) return args
  args = args ?? {}
  switch (operation) {
    case 'create': {
      if (args.data) args.data = { organizationId: orgId, ...args.data }
      return args
    }
    case 'createMany':
    case 'createManyAndReturn': {
      const data = args.data
      if (Array.isArray(data)) {
        args.data = data.map((row: any) => ({ organizationId: orgId, ...row }))
      } else if (data) {
        args.data = { organizationId: orgId, ...data }
      }
      return args
    }
    // Unique-field operations: extendedWhereUnique allows adding organizationId
    case 'findUnique':
    case 'findUniqueOrThrow':
    case 'update':
    case 'upsert':
    case 'delete': {
      args.where = { ...(args.where ?? {}), organizationId: orgId }
      return args
    }
    // List / bulk operations: wrap into AND
    case 'findFirst':
    case 'findFirstOrThrow':
    case 'findMany':
    case 'count':
    case 'aggregate':
    case 'groupBy':
    case 'updateMany':
    case 'deleteMany': {
      const where = args.where ?? {}
      args.where = { AND: [{ organizationId: orgId }, where] }
      return args
    }
    default:
      return args
  }
}

function orgExtension(orgId: string) {
  return {
    query: {
      $allModels: {
        $allOperations({ model, operation, args, query }: { model?: string; operation: string; args: any; query: (args: any) => Promise<any> }) {
          return query(injectOrg(model, operation, args, orgId))
        },
      },
    },
  }
}

/**
 * Organization-scoped Prisma client. All business reads/writes MUST go through
 * it (or through explicit organizationId inside transactions). The extension
 * injects the organization filter into every query, so services cannot forget it.
 */
export function org(orgId: string) {
  return prisma.$extends(orgExtension(orgId))
}
