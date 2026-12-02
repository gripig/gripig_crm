'use client'

// Календарь дел (ТЗ §12): День / Неделя / Месяц / Список + календарный Kanban.
// Перетаскивание в Kanban → перенос даты с сохранением времени (reschedule).

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ChevronLeft, ChevronRight, ListTodo, Plus } from 'lucide-react'
import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { api, ApiClientError } from '@/lib/api-client'
import { useHasPerm, useSession } from '@/hooks/use-session'
import { useUserOptions } from '@/components/contacts/reference-hooks'
import { ActivityFormDialog } from '@/components/activities/activity-form-dialog'
import type {
  ActivityRow,
  ActivityTypeRow,
  CalendarKanbanResponse,
  CalendarResponse,
} from '@/components/activities/activity-types'
import {
  formatOrgDate,
  formatOrgDateTime,
  localInputToIso,
  STATUS_BADGE,
  STATUS_LABELS,
  todayKey,
  weekdayIndex,
  WEEKDAY_LABELS,
} from '@/components/activities/activity-types'

type CalendarMode = 'kanban' | 'day' | 'week' | 'month' | 'list'

function shiftDateKey(startKey: string, days: number): string {
  const start = new Date(`${startKey}T00:00:00Z`)
  return new Date(start.getTime() + days * 86400000).toISOString().slice(0, 10)
}

function monthShift(startKey: string, delta: number): string {
  const [y, m, d] = startKey.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1 + delta, 1))
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  const day = Math.min(d, lastDay)
  return `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

const MONTH_NAMES = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь']

function periodTitle(mode: CalendarMode, cursor: string): string {
  const [y, m, d] = cursor.split('-').map(Number)
  const monthName = MONTH_NAMES[m - 1]
  if (mode === 'month') return `${monthName} ${y}`
  const fmt = (key: string) =>
    new Date(`${key}T12:00:00Z`).toLocaleDateString('ru-RU', { timeZone: 'UTC', day: 'numeric', month: 'short' })
  if (mode === 'day' || mode === 'list') return formatOrgDate(`${cursor}T12:00:00Z`, 'UTC')
  if (mode === 'kanban') {
    // Колонки Kanban — 7 дней от выбранной даты (не календарная неделя)
    const end = shiftDateKey(cursor, 6)
    return `${fmt(cursor)} — ${fmt(end)} ${y}`
  }
  const monday = shiftDateKey(cursor, -weekdayIndex(cursor))
  const sunday = shiftDateKey(monday, 6)
  void d
  return `${fmt(monday)} — ${fmt(sunday)} ${y}`
}

export function CalendarView() {
  const hasPerm = useHasPerm()
  const { data: session } = useSession()
  const timezone = session?.organization.timezone ?? 'UTC'
  const canCreate = hasPerm('activities', 'create')
  const queryClient = useQueryClient()
  const { data: users } = useUserOptions()
  const { data: types } = useQuery({
    queryKey: ['activity-types'],
    queryFn: () => api<{ items: ActivityTypeRow[] }>('/activity-types'),
    staleTime: 5 * 60_000,
  })

  const [mode, setMode] = useState<CalendarMode>('kanban')
  const [cursor, setCursor] = useState<string>(() => todayKey('UTC'))
  const [responsibleId, setResponsibleId] = useState<string>('ALL')
  const [typeId, setTypeId] = useState<string>('ALL')
  const [includeCompleted, setIncludeCompleted] = useState(true)

  const [formOpen, setFormOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<ActivityRow | undefined>(undefined)
  const [defaultStartIso, setDefaultStartIso] = useState<string | undefined>(undefined)

  const today = todayKey(timezone)
  const filters = {
    responsibleId: responsibleId === 'ALL' ? undefined : responsibleId,
    typeId: typeId === 'ALL' ? undefined : typeId,
  }

  const calendarQuery = useQuery<CalendarKanbanResponse | CalendarResponse, Error, CalendarKanbanResponse | CalendarResponse, (string | boolean)[]>({
    queryKey: ['calendar', mode, cursor, responsibleId, typeId, includeCompleted],
    queryFn: () => {
      if (mode === 'kanban') {
        return api<CalendarKanbanResponse>('/activities/calendar-kanban', {
          query: { start: cursor, days: 7, ...filters },
        })
      }
      return api<CalendarResponse>('/calendar', {
        query: {
          view: mode,
          date: cursor,
          includeCompleted: includeCompleted ? 'true' : 'false',
          ...filters,
        },
      })
    },
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['calendar'] })
    queryClient.invalidateQueries({ queryKey: ['activities'] })
    queryClient.invalidateQueries({ queryKey: ['leads-kanban'] })
    queryClient.invalidateQueries({ queryKey: ['deals-kanban'] })
    queryClient.invalidateQueries({ queryKey: ['notifications'] })
  }

  const rescheduleMutation = useMutation({
    mutationFn: async ({ id, startAt }: { id: string; startAt: string }) =>
      api<ActivityRow>(`/activities/${id}/reschedule`, { method: 'POST', body: { startAt } }),
    onSuccess: () => {
      toast.success('Дело перенесено')
      invalidate()
    },
    onError: (error) => {
      const message = error instanceof ApiClientError ? error.message : 'Не удалось перенести дело'
      toast.error(message)
      invalidate()
    },
  })

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

  function onDragEnd(event: DragEndEvent) {
    const activityId = String(event.active.id)
    const targetDate = event.over?.id ? String(event.over.id) : null
    if (!targetDate) return
    const card = event.active.data.current?.activity as ActivityRow | undefined
    if (!card) return
    const localTime = card.orgTime ?? '09:00'
    const startAt = localInputToIso(`${targetDate}T${localTime}`, timezone)
    if (card.orgDate === targetDate) return
    rescheduleMutation.mutate({ id: activityId, startAt })
  }

  function step(delta: number) {
    if (mode === 'week' || mode === 'kanban') setCursor(shiftDateKey(cursor, delta * 7))
    else if (mode === 'month') setCursor(monthShift(cursor, delta))
    else setCursor(shiftDateKey(cursor, delta))
  }

  function openCreate(dateKey?: string, time = '09:00') {
    setEditTarget(undefined)
    setDefaultStartIso(dateKey ? localInputToIso(`${dateKey}T${time}`, timezone) : undefined)
    setFormOpen(true)
  }

  function openEdit(activity: ActivityRow) {
    setDefaultStartIso(undefined)
    setEditTarget(activity)
    setFormOpen(true)
  }

  const kanbanColumns = mode === 'kanban' && calendarQuery.data ? (calendarQuery.data as CalendarKanbanResponse).columns : []
  const calendarDays = mode !== 'kanban' && calendarQuery.data ? (calendarQuery.data as CalendarResponse).days ?? [] : []
  const calendarItems = mode !== 'kanban' && calendarQuery.data ? (calendarQuery.data as CalendarResponse).items ?? [] : []

  const itemsByDay = useMemo(() => {
    const map = new Map<string, ActivityRow[]>()
    for (const item of calendarItems) {
      const key = item.orgDate ?? item.startAt.slice(0, 10)
      const list = map.get(key) ?? []
      list.push(item)
      map.set(key, list)
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.startAt.localeCompare(b.startAt))
    }
    return map
  }, [calendarItems])

  // Сетка месяца: недели с хвостами соседних месяцев
  const monthGrid = useMemo(() => {
    if (mode !== 'month' || calendarDays.length === 0) return []
    const keys = calendarDays.map((d) => d.date)
    const weeks: string[][] = []
    for (let i = 0; i < keys.length; i += 7) weeks.push(keys.slice(i, i + 7))
    return weeks
  }, [mode, calendarDays])

  function statusChip(a: ActivityRow) {
    const overdue = a.isOverdue ?? (a.status === 'PLANNED' && new Date(a.startAt) < new Date())
    if (overdue) return <Badge variant="outline" className="bg-red-100 text-red-800 border-transparent text-[10px] px-1 py-0">Просрочено</Badge>
    return <Badge variant="outline" className={`${STATUS_BADGE[a.status]} border-transparent text-[10px] px-1 py-0`}>{STATUS_LABELS[a.status]}</Badge>
  }

  function ActivityCard({ a }: { a: ActivityRow }) {
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
      id: a.id,
      data: { activity: a },
    })
    return (
      <button
        ref={setNodeRef}
        {...attributes}
        {...listeners}
        onClick={() => openEdit(a)}
        className={`w-full text-left rounded-md border px-2 py-1.5 bg-background hover:bg-accent/60 transition-colors ${
          isDragging ? 'opacity-40' : ''
        }`}
        title={`${a.title} — ${a.typeName}`}
      >
        <div className="flex items-center justify-between gap-1">
          <span className="text-xs font-medium text-muted-foreground tabular-nums">{a.orgTime ?? ''}</span>
          {statusChip(a)}
        </div>
        <div className="text-sm font-medium leading-tight mt-0.5 line-clamp-2">{a.title}</div>
        <div className="text-xs text-muted-foreground mt-0.5 truncate">
          {a.leadTitle ? `Лид: ${a.leadTitle}` : a.dealTitle ? `Сделка: ${a.dealTitle}` : a.typeName}
        </div>
        <div className="text-xs text-muted-foreground truncate">{a.responsibleName}</div>
      </button>
    )
  }

  function DayColumnHeader({ dateKey }: { dateKey: string }) {
    const isToday = dateKey === today
    return (
      <div className={`flex items-center justify-between px-2 py-1.5 border-b rounded-t-lg ${isToday ? 'bg-accent/60' : ''}`}>
        <div className="text-sm">
          <span className={`font-medium ${isToday ? 'text-primary' : ''}`}>
            {WEEKDAY_LABELS[weekdayIndex(dateKey)]} · {new Date(`${dateKey}T12:00:00Z`).getUTCDate()}
          </span>
          {isToday && <span className="ml-1.5 text-xs text-muted-foreground">сегодня</span>}
        </div>
        {canCreate && (
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            aria-label="Добавить дело"
            onClick={() => openCreate(dateKey)}
          >
            <Plus className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    )
  }

  function EmptyDay({ dateKey }: { dateKey?: string }) {
    return (
      <div className="flex flex-col items-center justify-center gap-1 py-4 text-xs text-muted-foreground">
        <span>Дел нет</span>
        {canCreate && dateKey && (
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => openCreate(dateKey)}>
            <Plus className="h-3 w-3 mr-1" />
            Добавить
          </Button>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" onClick={() => step(-1)} aria-label="Назад">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={() => setCursor(today)}>
            Сегодня
          </Button>
          <Button variant="outline" size="icon" onClick={() => step(1)} aria-label="Вперёд">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <div className="text-sm font-medium min-w-48">{periodTitle(mode, cursor)}</div>
        {canCreate && (
          <Button className="ml-auto" onClick={() => openCreate(mode === 'day' || mode === 'list' ? cursor : undefined)}>
            <Plus className="h-4 w-4" />
            Новое дело
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Tabs value={mode} onValueChange={(v) => setMode(v as CalendarMode)}>
          <TabsList>
            <TabsTrigger value="kanban">Kanban</TabsTrigger>
            <TabsTrigger value="day">День</TabsTrigger>
            <TabsTrigger value="week">Неделя</TabsTrigger>
            <TabsTrigger value="month">Месяц</TabsTrigger>
            <TabsTrigger value="list">Список</TabsTrigger>
          </TabsList>
        </Tabs>
        <Select value={responsibleId} onValueChange={(v) => setResponsibleId(v)}>
          <SelectTrigger className="w-44"><SelectValue placeholder="Сотрудник" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Все сотрудники</SelectItem>
            {(users?.items ?? []).map((u) => (
              <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={typeId} onValueChange={(v) => setTypeId(v)}>
          <SelectTrigger className="w-40"><SelectValue placeholder="Тип" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Все типы</SelectItem>
            {(types?.items ?? []).map((t) => (
              <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {mode !== 'kanban' && (
          <label className="flex items-center gap-1.5 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={includeCompleted}
              onChange={(e) => setIncludeCompleted(e.target.checked)}
              className="accent-primary"
            />
            Показывать выполненные и отменённые
          </label>
        )}
      </div>

      {calendarQuery.isLoading ? (
        <div className="rounded-lg border p-4 space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : (
        <>
          {/* ─── Календарный Kanban: колонки-дни, перетаскивание между днями ─── */}
          {mode === 'kanban' && (
            <DndContext sensors={sensors} onDragEnd={onDragEnd}>
              <div className="grid gap-2 grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-7">
                {kanbanColumns.map((col) => (
                  <KanbanDayColumn
                    key={col.date}
                    dateKey={col.date}
                    isToday={col.isToday}
                    count={col.activities.length}
                    activities={col.activities}
                    cardSlot={(a) => <ActivityCard a={a} />}
                    headerSlot={<DayColumnHeader dateKey={col.date} />}
                    emptySlot={<EmptyDay dateKey={col.date} />}
                  />
                ))}
              </div>
            </DndContext>
          )}

          {/* ─── День ─── */}
          {mode === 'day' && (
            <div className="rounded-lg border">
              <DayColumnHeader dateKey={cursor} />
              <div className="divide-y">
                {(itemsByDay.get(cursor) ?? []).length === 0 ? (
                  <EmptyDay dateKey={cursor} />
                ) : (
                  (itemsByDay.get(cursor) ?? []).map((a) => (
                    <button
                      key={a.id}
                      onClick={() => openEdit(a)}
                      className="w-full text-left flex items-center gap-3 px-3 py-2.5 hover:bg-accent/50 transition-colors"
                    >
                      <span className="text-sm font-semibold tabular-nums w-14 shrink-0">{a.orgTime ?? ''}</span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium truncate">{a.title}</div>
                        <div className="text-xs text-muted-foreground">
                          {a.typeName}
                          {a.leadTitle ? ` · Лид: ${a.leadTitle}` : a.dealTitle ? ` · Сделка: ${a.dealTitle}` : ''}
                          {` · ${a.responsibleName}`}
                        </div>
                      </div>
                      {statusChip(a)}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ─── Неделя ─── */}
          {mode === 'week' && (
            <div className="grid gap-2 grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-7">
              {calendarDays.map((d) => (
                <div key={d.date} className="rounded-lg border flex flex-col min-h-40">
                  <DayColumnHeader dateKey={d.date} />
                  <div className="flex-1 p-1.5 space-y-1.5">
                    {(itemsByDay.get(d.date) ?? []).length === 0 ? (
                      <EmptyDay dateKey={d.date} />
                    ) : (
                      (itemsByDay.get(d.date) ?? []).map((a) => <ActivityCard key={a.id} a={a} />)
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* ─── Месяц ─── */}
          {mode === 'month' && (
            <div className="rounded-lg border overflow-x-auto">
              <div className="min-w-[700px]">
                <div className="grid grid-cols-7 border-b">
                  {WEEKDAY_LABELS.map((w) => (
                    <div key={w} className="px-2 py-1.5 text-xs font-medium text-muted-foreground text-center">
                      {w}
                    </div>
                  ))}
                </div>
                {monthGrid.map((week, wi) => (
                  <div key={wi} className="grid grid-cols-7 border-b last:border-b-0">
                    {week.map((dateKey) => {
                      const inMonth = dateKey.slice(0, 7) === cursor.slice(0, 7)
                      const dayItems = itemsByDay.get(dateKey) ?? []
                      return (
                        <div
                          key={dateKey}
                          className={`min-h-24 p-1.5 border-r last:border-r-0 ${dateKey === today ? 'bg-accent/40' : ''} ${
                            inMonth ? '' : 'opacity-50'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <button
                              className="text-xs font-medium hover:underline"
                              onClick={() => {
                                setCursor(dateKey)
                                setMode('day')
                              }}
                            >
                              {Number(dateKey.slice(8))}
                            </button>
                            {canCreate && (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-5 w-5"
                                aria-label="Добавить дело"
                                onClick={() => openCreate(dateKey)}
                              >
                                <Plus className="h-3 w-3" />
                              </Button>
                            )}
                          </div>
                          <div className="mt-1 space-y-1">
                            {dayItems.slice(0, 3).map((a) => (
                              <button
                                key={a.id}
                                onClick={() => openEdit(a)}
                                className="w-full text-left text-[11px] leading-tight rounded bg-muted px-1 py-0.5 hover:bg-accent truncate"
                                title={`${a.orgTime ?? ''} ${a.title}`}
                              >
                                <span className="tabular-nums text-muted-foreground">{a.orgTime}</span>{' '}
                                {a.title}
                              </button>
                            ))}
                            {dayItems.length > 3 && (
                              <button
                                className="text-[11px] text-muted-foreground hover:underline px-1"
                                onClick={() => {
                                  setCursor(dateKey)
                                  setMode('day')
                                }}
                              >
                                ещё {dayItems.length - 3}…
                              </button>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ─── Список ─── */}
          {mode === 'list' && (
            <div className="rounded-lg border divide-y">
              {(itemsByDay.get(cursor) ?? []).length === 0 ? (
                <EmptyDay dateKey={cursor} />
              ) : (
                (itemsByDay.get(cursor) ?? []).map((a) => (
                  <button
                    key={a.id}
                    onClick={() => openEdit(a)}
                    className="w-full text-left flex items-center gap-3 px-3 py-2.5 hover:bg-accent/50 transition-colors"
                  >
                    <ListTodo className="h-4 w-4 text-muted-foreground shrink-0" />
                    <span className="text-sm font-semibold tabular-nums w-14 shrink-0">{a.orgTime ?? ''}</span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">{a.title}</div>
                      <div className="text-xs text-muted-foreground">
                        {a.typeName}
                        {a.leadTitle ? ` · Лид: ${a.leadTitle}` : a.dealTitle ? ` · Сделка: ${a.dealTitle}` : ''}
                        {` · ${a.responsibleName}`}
                      </div>
                    </div>
                    {statusChip(a)}
                  </button>
                ))
              )}
            </div>
          )}
        </>
      )}

      <ActivityFormDialog
        open={formOpen}
        activity={editTarget}
        defaultStartIso={defaultStartIso}
        onOpenChange={(open) => {
          setFormOpen(open)
          if (!open) {
            setEditTarget(undefined)
            setDefaultStartIso(undefined)
          }
        }}
      />
    </div>
  )
}

// Droppable колонка дня для Kanban-календаря
function KanbanDayColumn({
  dateKey,
  isToday,
  count,
  activities,
  cardSlot,
  headerSlot,
  emptySlot,
}: {
  dateKey: string
  isToday: boolean
  count: number
  activities: ActivityRow[]
  cardSlot: (a: ActivityRow) => React.ReactNode
  headerSlot: React.ReactNode
  emptySlot: React.ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({ id: dateKey })
  return (
    <div
      ref={setNodeRef}
      className={`rounded-lg border flex flex-col min-h-48 ${
        isOver ? 'ring-2 ring-primary bg-accent/30' : isToday ? 'border-primary/40' : ''
      }`}
    >
      {headerSlot}
      <div className="flex-1 p-1.5 space-y-1.5" data-count={count}>
        {activities.length === 0 ? emptySlot : activities.map((a) => <div key={a.id}>{cardSlot(a)}</div>)}
      </div>
    </div>
  )
}
