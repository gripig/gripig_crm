'use client'

// Блок «Дела и задачи» для карточек лида/сделки/контакта/компании:
// список дел по связи, создание и редактирование.

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { ru } from 'date-fns/locale'
import { CircleCheck, Plus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/api-client'
import { useHasPerm } from '@/hooks/use-session'
import { ActivityFormDialog, type ActivityLink } from '@/components/activities/activity-form-dialog'
import type { ActivityRow } from '@/components/activities/activity-types'
import { STATUS_BADGE, STATUS_LABELS } from '@/components/activities/activity-types'

export function ActivityListBlock({
  title = 'Дела и задачи',
  link,
  onInvalidated,
}: {
  title?: string
  link: ActivityLink
  onInvalidated?: () => void
}) {
  const hasPerm = useHasPerm()
  const canCreate = hasPerm('activities', 'create')
  const queryClient = useQueryClient()
  const [formOpen, setFormOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<ActivityRow | undefined>(undefined)

  const linkKey = Object.entries(link)
    .filter(([, id]) => !!id)
    .map(([key, id]) => `${key}:${id}`)
    .join('|')
  const queryParam = Object.entries(link).find(([, id]) => !!id)
  const queryKey0 = queryParam ? queryParam[0] : 'none'
  const queryValue = queryParam ? queryParam[1] : ''

  const listQuery = useQuery({
    queryKey: ['activities', 'linked', linkKey],
    queryFn: () =>
      api<{ items: ActivityRow[]; total: number }>('/activities', {
        query: { pageSize: 50, [queryKey0]: queryValue },
      }),
    enabled: queryValue !== '',
  })

  const rows = (listQuery.data?.items ?? []).filter(
    (a) => (link.leadId && a.leadId === link.leadId) || (link.dealId && a.dealId === link.dealId) || (link.contactId && a.contactId === link.contactId) || (link.companyId && a.companyId === link.companyId),
  )
  // сортировка по времени начала
  rows.sort((a, b) => a.startAt.localeCompare(b.startAt))

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ['activities'] })
    queryClient.invalidateQueries({ queryKey: ['calendar'] })
    queryClient.invalidateQueries({ queryKey: ['calendar-kanban'] })
    queryClient.invalidateQueries({ queryKey: ['leads-kanban'] })
    queryClient.invalidateQueries({ queryKey: ['deals-kanban'] })
    queryClient.invalidateQueries({ queryKey: ['notifications'] })
    onInvalidated?.()
  }

  const overdue = (a: ActivityRow) => a.isOverdue ?? (a.status === 'PLANNED' && new Date(a.startAt) < new Date())

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center justify-between text-base">
          <span>{title}</span>
          {canCreate && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setEditTarget(undefined)
                setFormOpen(true)
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Добавить дело
            </Button>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Дела отсутствуют{canCreate ? ' — создайте первое дело, оно появится здесь и в календаре' : ''}.
          </p>
        ) : (
          <ul className="space-y-2">
            {rows.map((activity) => (
              <li
                key={activity.id}
                className={`rounded-md border p-2 text-sm ${canCreate ? 'cursor-pointer hover:bg-accent/50' : ''}`}
                onClick={() => {
                  if (canCreate) {
                    setEditTarget(activity)
                    setFormOpen(true)
                  }
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{activity.title}</span>
                  {overdue(activity) ? (
                    <Badge variant="outline" className="bg-red-100 text-red-800 border-transparent">Просрочено</Badge>
                  ) : (
                    <Badge variant="outline" className={STATUS_BADGE[activity.status]}>
                      {STATUS_LABELS[activity.status]}
                    </Badge>
                  )}
                </div>
                <div className="text-xs text-muted-foreground flex items-center gap-2">
                  {activity.status === 'DONE' && <CircleCheck className="h-3 w-3 text-emerald-600" />}
                  {activity.typeName} · {format(new Date(activity.startAt), 'd MMM yyyy, HH:mm', { locale: ru })} · {activity.responsibleName}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <ActivityFormDialog
        open={formOpen}
        activity={editTarget}
        link={link}
        onOpenChange={(open) => {
          setFormOpen(open)
          if (!open) setEditTarget(undefined)
          else invalidate()
        }}
      />
    </Card>
  )
}
