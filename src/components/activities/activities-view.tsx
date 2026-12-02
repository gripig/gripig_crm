'use client'

// Раздел «Дела» (ТЗ §11): список с фильтрами, завершение/отмена/перенос, удаление.

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  CalendarClock,
  CircleCheck,
  CircleX,
  ListTodo,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { api, ApiClientError } from '@/lib/api-client'
import { useHasPerm, useSession } from '@/hooks/use-session'
import { useUserOptions } from '@/components/contacts/reference-hooks'
import { ActivityFormDialog } from '@/components/activities/activity-form-dialog'
import type {
  ActivityRow,
  ActivityTypeRow,
} from '@/components/activities/activity-types'
import { formatOrgDateTime, STATUS_BADGE, STATUS_LABELS } from '@/components/activities/activity-types'

const PAGE_SIZE = 25

export function ActivitiesView() {
  const hasPerm = useHasPerm()
  const { data: session } = useSession()
  const timezone = session?.organization.timezone ?? 'UTC'
  const canCreate = hasPerm('activities', 'create')
  const canUpdate = hasPerm('activities', 'update')
  const canDelete = hasPerm('activities', 'delete')
  const queryClient = useQueryClient()
  const { data: users } = useUserOptions()
  const { data: types } = useQuery({
    queryKey: ['activity-types'],
    queryFn: () => api<{ items: ActivityTypeRow[] }>('/activity-types'),
    staleTime: 5 * 60_000,
  })

  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<string>('ALL')
  const [typeId, setTypeId] = useState<string>('ALL')
  const [responsibleId, setResponsibleId] = useState<string>('ALL')
  const [page, setPage] = useState(1)

  const [formOpen, setFormOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<ActivityRow | undefined>(undefined)
  const [deleteTarget, setDeleteTarget] = useState<ActivityRow | null>(null)

  const listQuery = useQuery({
    queryKey: ['activities', 'list', page, search, status, typeId, responsibleId],
    queryFn: () =>
      api<{ items: ActivityRow[]; total: number; page: number; pageSize: number; totalPages: number }>(
        '/activities',
        {
          query: {
            page,
            pageSize: PAGE_SIZE,
            q: search || undefined,
            status: status === 'ALL' ? undefined : status,
            typeId: typeId === 'ALL' ? undefined : typeId,
            responsibleId: responsibleId === 'ALL' ? undefined : responsibleId,
          },
        },
      ),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['activities'] })
    queryClient.invalidateQueries({ queryKey: ['calendar'] })
    queryClient.invalidateQueries({ queryKey: ['calendar-kanban'] })
    queryClient.invalidateQueries({ queryKey: ['leads-kanban'] })
    queryClient.invalidateQueries({ queryKey: ['deals-kanban'] })
    queryClient.invalidateQueries({ queryKey: ['notifications'] })
  }

  const statusMutation = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: 'complete' | 'cancel' }) =>
      api<ActivityRow>(`/activities/${id}/${action}`, { method: 'POST' }),
    onSuccess: (result, vars) => {
      toast.success(vars.action === 'complete' ? 'Дело выполнено' : 'Дело отменено')
      invalidate()
    },
    onError: (error) => {
      const message = error instanceof ApiClientError ? error.message : 'Не удалось изменить дело'
      toast.error(message)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => api(`/activities/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Дело удалено')
      setDeleteTarget(null)
      invalidate()
    },
    onError: (error) => {
      const message = error instanceof ApiClientError ? error.message : 'Не удалось удалить дело'
      toast.error(message)
    },
  })

  const rows = listQuery.data?.items ?? []
  const total = listQuery.data?.total ?? 0
  const totalPages = listQuery.data?.totalPages ?? 1
  const hasFilters = status !== 'ALL' || typeId !== 'ALL' || responsibleId !== 'ALL' || !!search

  const statusFilterItems = useMemo(
    () => [
      { value: 'ALL', label: 'Все статусы' },
      { value: 'OVERDUE', label: 'Просроченные' },
      ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label })),
    ],
    [],
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          onClick={() => {
            setSearchInput('')
            setSearch('')
            setStatus('ALL')
            setTypeId('ALL')
            setResponsibleId('ALL')
            setPage(1)
          }}
          variant="ghost"
          size="sm"
          className="mr-auto"
        >
          <ListTodo className="h-4 w-4 mr-1" />
          Все дела
        </Button>
        {canCreate && (
          <Button
            onClick={() => {
              setEditTarget(undefined)
              setFormOpen(true)
            }}
          >
            <Plus className="h-4 w-4" />
            Новое дело
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Input
          className="w-56 h-9"
          placeholder="Поиск по названию"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              setSearch(searchInput.trim())
              setPage(1)
            }
          }}
        />
        <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1) }}>
          <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            {statusFilterItems.map((s) => (
              <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={typeId} onValueChange={(v) => { setTypeId(v); setPage(1) }}>
          <SelectTrigger className="w-40"><SelectValue placeholder="Тип" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Все типы</SelectItem>
            {(types?.items ?? []).map((t) => (
              <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={responsibleId} onValueChange={(v) => { setResponsibleId(v); setPage(1) }}>
          <SelectTrigger className="w-48"><SelectValue placeholder="Ответственный" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Все ответственные</SelectItem>
            {(users?.items ?? []).map((u) => (
              <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {hasFilters && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearchInput('')
              setSearch('')
              setStatus('ALL')
              setTypeId('ALL')
              setResponsibleId('ALL')
              setPage(1)
            }}
          >
            Сбросить фильтры
          </Button>
        )}
      </div>

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Дело</TableHead>
              <TableHead>Тип</TableHead>
              <TableHead className="hidden md:table-cell">Начало</TableHead>
              <TableHead className="hidden lg:table-cell">Связь</TableHead>
              <TableHead className="hidden lg:table-cell">Ответственный</TableHead>
              <TableHead>Статус</TableHead>
              {(canUpdate || canDelete) && <TableHead className="w-12" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {listQuery.isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  {Array.from({ length: 7 }).map((_, j) => (
                    <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
                  ))}
                </TableRow>
              ))
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-28 text-center">
                  <div className="text-muted-foreground">
                    {hasFilters
                      ? 'Ничего не найдено — измените фильтры'
                      : 'Дел пока нет. Создайте дело из карточки лида/сделки или кнопкой «Новое дело»'}
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              rows.map((a) => {
                const isOpen = a.status === 'PLANNED' || a.status === 'IN_PROGRESS'
                const overdue = a.isOverdue ?? (a.status === 'PLANNED' && new Date(a.startAt) < new Date())
                const linkTitle = a.leadTitle
                  ? `Лид: ${a.leadTitle}`
                  : a.dealTitle
                    ? `Сделка: ${a.dealTitle}`
                    : a.contactName
                      ? `Контакт: ${a.contactName}`
                      : a.companyName
                        ? `Компания: ${a.companyName}`
                        : null
                return (
                  <TableRow key={a.id}>
                    <TableCell>
                      <div className="font-medium flex items-center gap-1.5">
                        {overdue && <CalendarClock className="h-3.5 w-3.5 text-destructive shrink-0" />}
                        <span className="truncate max-w-64">{a.title}</span>
                      </div>
                      {a.description && (
                        <div className="text-xs text-muted-foreground mt-0.5 line-clamp-1 max-w-72">{a.description}</div>
                      )}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{a.typeName}</TableCell>
                    <TableCell className="hidden md:table-cell text-sm whitespace-nowrap">
                      {formatOrgDateTime(a.startAt, timezone)}
                    </TableCell>
                    <TableCell className="hidden lg:table-cell text-sm text-muted-foreground">{linkTitle ?? '—'}</TableCell>
                    <TableCell className="hidden lg:table-cell text-sm">{a.responsibleName}</TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={
                          overdue
                            ? 'bg-red-100 text-red-800 border-transparent'
                            : STATUS_BADGE[a.status]
                        }
                      >
                        {overdue ? 'Просрочено' : STATUS_LABELS[a.status]}
                      </Badge>
                    </TableCell>
                    {(canUpdate || canDelete) && (
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label="Действия">
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-52">
                            {canUpdate && isOpen && (
                              <>
                                <DropdownMenuItem onClick={() => statusMutation.mutate({ id: a.id, action: 'complete' })}>
                                  <CircleCheck className="h-4 w-4 mr-2" />
                                  Выполнить
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => statusMutation.mutate({ id: a.id, action: 'cancel' })}>
                                  <CircleX className="h-4 w-4 mr-2" />
                                  Отменить
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => {
                                    setEditTarget(a)
                                    setFormOpen(true)
                                  }}
                                >
                                  <Pencil className="h-4 w-4 mr-2" />
                                  Редактировать
                                </DropdownMenuItem>
                              </>
                            )}
                            {canDelete && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  className="text-destructive focus:text-destructive"
                                  onClick={() => setDeleteTarget(a)}
                                >
                                  <Trash2 className="h-4 w-4 mr-2" />
                                  Удалить
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    )}
                  </TableRow>
                )
              })
            )}
          </TableBody>
        </Table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">Всего: {total}</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Назад
            </Button>
            <span className="text-sm px-2 py-1.5">{page} / {totalPages}</span>
            <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
              Вперёд
            </Button>
          </div>
        </div>
      )}

      <ActivityFormDialog
        open={formOpen}
        activity={editTarget}
        onOpenChange={(open) => {
          setFormOpen(open)
          if (!open) setEditTarget(undefined)
        }}
      />

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить дело?</AlertDialogTitle>
            <AlertDialogDescription>
              Дело «{deleteTarget?.title}» будет удалено безвозвратно. История останется в журнале аудита.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
