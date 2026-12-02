'use client'

// Раздел «Журнал аудита» (ТЗ §15): хронология всех операций, только чтение.

import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { ru } from 'date-fns/locale'
import { History } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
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
import { api } from '@/lib/api-client'

interface AuditRow {
  id: string
  action: string
  entityType: string | null
  entityId: string | null
  field: string | null
  oldValue: string | null
  newValue: string | null
  ip: string | null
  createdAt: string
  actor: string | null
}

const ACTION_LABELS: Record<string, string> = {
  created: 'Создание',
  updated: 'Изменение',
  deleted: 'Удаление',
  restored: 'Восстановление',
  merged: 'Объединение',
  stage_changed: 'Изменение этапа',
  responsible_changed: 'Смена ответственного',
  status_changed: 'Изменение статуса',
  converted: 'Конвертация',
  deal_closed: 'Закрытие сделки',
  comment_added: 'Добавление комментария',
  comment_updated: 'Изменение комментария',
  comment_deleted: 'Удаление комментария',
  activity_created: 'Создание дела',
  activity_completed: 'Завершение дела',
  activity_canceled: 'Отмена дела',
  activity_updated: 'Изменение дела',
  activity_deleted: 'Удаление дела',
  permission_changed: 'Изменение прав',
  role_created: 'Создание роли',
  role_updated: 'Изменение роли',
  role_deleted: 'Удаление роли',
  user_created: 'Создание пользователя',
  user_updated: 'Изменение пользователя',
  user_blocked: 'Блокировка пользователя',
  user_unblocked: 'Разблокировка пользователя',
  password_reset: 'Сброс пароля',
  password_changed: 'Смена пароля',
  logged_in: 'Вход в систему',
  login_failed: 'Неудачный вход',
  logged_out: 'Выход',
  import_executed: 'Импорт контактов',
  api_lead_created: 'Лид с внешнего сайта',
  file_uploaded: 'Загрузка файла',
  settings_changed: 'Изменение настроек',
}

const ENTITY_LABELS: Record<string, string> = {
  LEAD: 'Лид',
  DEAL: 'Сделка',
  CONTACT: 'Контакт',
  COMPANY: 'Компания',
  ACTIVITY: 'Дело',
}

const PAGE_SIZE = 50

export function AuditView() {
  const [page, setPage] = useState(1)
  const [entityType, setEntityType] = useState('ALL')
  const [action, setAction] = useState('ALL')
  const [q, setQ] = useState('')

  const auditQuery = useQuery({
    queryKey: ['audit', page, entityType, action, q],
    queryFn: () =>
      api<{ items: AuditRow[]; total: number }>('/audit', {
        query: {
          page,
          pageSize: PAGE_SIZE,
          entityType: entityType === 'ALL' ? undefined : entityType,
          action: action === 'ALL' ? undefined : action,
          ...(q.trim() ? {} : {}),
        },
      }),
  })

  // Поиск по тексту записей — клиентская фильтрация текущей страницы (сервер — по действию/типу)
  const rows = useMemo(() => {
    const items = auditQuery.data?.items ?? []
    if (!q.trim()) return items
    const needle = q.trim().toLowerCase()
    return items.filter(
      (row) =>
        (row.oldValue ?? '').toLowerCase().includes(needle) ||
        (row.newValue ?? '').toLowerCase().includes(needle) ||
        (row.actor ?? '').toLowerCase().includes(needle) ||
        (row.field ?? '').toLowerCase().includes(needle),
    )
  }, [auditQuery.data, q])

  const total = auditQuery.data?.total ?? 0
  const totalPages = Math.max(Math.ceil(total / PAGE_SIZE), 1)
  const hasFilters = entityType !== 'ALL' || action !== 'ALL' || !!q.trim()

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="h-4 w-4" />
            Журнал аудита
            <Badge variant="secondary">{total}</Badge>
          </CardTitle>
          <CardDescription>
            Единый журнал всех операций (ТЗ §15). Записи защищены от изменения и удаления.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-2 text-sm mb-3">
            <Input
              className="w-56 h-9"
              placeholder="Поиск по значениям и авторам"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <Select value={entityType} onValueChange={(v) => { setEntityType(v); setPage(1) }}>
              <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Все сущности</SelectItem>
                {Object.entries(ENTITY_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={action} onValueChange={(v) => { setAction(v); setPage(1) }}>
              <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Все действия</SelectItem>
                {Object.entries(ACTION_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {hasFilters && (
              <Button variant="ghost" size="sm" onClick={() => { setEntityType('ALL'); setAction('ALL'); setQ(''); setPage(1) }}>
                Сбросить фильтры
              </Button>
            )}
          </div>

          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Время</TableHead>
                  <TableHead>Действие</TableHead>
                  <TableHead className="hidden md:table-cell">Сущность</TableHead>
                  <TableHead className="hidden lg:table-cell">Изменение</TableHead>
                  <TableHead className="hidden sm:table-cell">Автор</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {auditQuery.isLoading ? (
                  Array.from({ length: 8 }).map((_, i) => (
                    <TableRow key={i}>
                      {Array.from({ length: 5 }).map((_, j) => (
                        <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                      {hasFilters ? 'Ничего не найдено — измените фильтры' : 'Записей пока нет'}
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="text-sm whitespace-nowrap">
                        {format(new Date(row.createdAt), 'd MMM HH:mm:ss', { locale: ru })}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="font-normal">
                          {ACTION_LABELS[row.action] ?? row.action}
                        </Badge>
                        {row.field && <div className="text-xs text-muted-foreground mt-0.5">{row.field}</div>}
                      </TableCell>
                      <TableCell className="hidden md:table-cell text-sm text-muted-foreground">
                        {row.entityType ? ENTITY_LABELS[row.entityType] ?? row.entityType : '—'}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell text-sm max-w-80">
                        {row.oldValue != null || row.newValue != null ? (
                          <span className="text-muted-foreground break-words line-clamp-2">
                            {row.oldValue && <span className="line-through opacity-70">{row.oldValue.slice(0, 120)}</span>}
                            {row.oldValue && row.newValue && <span className="mx-1">→</span>}
                            {row.newValue && <span>{row.newValue.slice(0, 120)}</span>}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="hidden sm:table-cell text-sm text-muted-foreground">
                        {row.actor ?? 'Система'}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between mt-3">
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
        </CardContent>
      </Card>
    </div>
  )
}
