import { defineRoute } from '@/lib/api'
import { PERMISSION_CATALOG, ACTION_LABELS, MODULE_LABELS } from '@/lib/permissions'

export const GET = defineRoute({}, async () => {
  return {
    modules: PERMISSION_CATALOG.map((entry) => ({
      module: entry.module,
      label: MODULE_LABELS[entry.module],
      actions: entry.actions.map((action) => ({ code: action, label: ACTION_LABELS[action] ?? action })),
    })),
  }
})
