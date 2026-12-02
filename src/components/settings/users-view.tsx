'use client'

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { format } from 'date-fns'
import { ru } from 'date-fns/locale'
import { MoreHorizontal, Plus, Search, ShieldCheck, Clock, UserCog } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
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
import { api, ApiClientError } from '@/lib/api-client'
import { useHasPerm } from '@/hooks/use-session'
import { UserFormDialog } from '@/components/settings/user-form-dialog'
import { UserPermissionsDialog } from '@/components/settings/user-permissions-dialog'
import { UserSessionsDialog } from '@/components/settings/user-sessions-dialog'
import { GeneratedPasswordDialog } from '@/components/settings/generated-password-dialog'

export interface UserRow {
  id: string
  email: string
  firstName: string
  lastName: string | null
  middleName: string | null
  phone: string | null
  isActive: boolean
  isSuperAdmin: boolean
  mustChangePassword: boolean
  departmentId: string | null
  departmentName: string | null
  roles: { id: string; name: string }[]
  lastLoginAt: string | null
  createdAt: string
}

function fullName(user: UserRow): string {
  return [user.lastName, user.firstName, user.middleName].filter(Boolean).join(' ')
}

export function UsersView() {
  const hasPerm = useHasPerm()
  const canManage = hasPerm('users', 'manage')
  const queryClient = useQueryClient()

  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [formDialog, setFormDialog] = useState<{ open: boolean; user?: UserRow }>({ open: false })
  const [permsUser, setPermsUser] = useState<UserRow | null>(null)
  const [sessionsUser, setSessionsUser] = useState<UserRow | null>(null)
  const [blockTarget, setBlockTarget] = useState<UserRow | null>(null)
  const [unblockTarget, setUnblockTarget] = useState<UserRow | null>(null)
  const [resetTarget, setResetTarget] = useState<UserRow | null>(null)
  const [generated, setGenerated] = useState<{ password: string; email: string } | null>(null)

  const pageSize = 25
  const usersQuery = useQuery({
    queryKey: ['users', page, search],
    queryFn: () => api<{ items: UserRow[]; total: number }>('/users', { query: { page, pageSize, q: search } }),
  })

  function applySearch() {
    setPage(1)
    setSearch(searchInput.trim())
  }

  const blockMutation = useMutation({
    mutationFn: (id: string) => api(`/users/${id}/block`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Пользователь заблокирован, его сессии завершены')
      queryClient.invalidateQueries({ queryKey: ['users'] })
      setBlockTarget(null)
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось заблокировать пользователя'),
  })

  const unblockMutation = useMutation({
    mutationFn: (id: string) => api(`/users/${id}/unblock`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Пользователь разблокирован')
      queryClient.invalidateQueries({ queryKey: ['users'] })
      setUnblockTarget(null)
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось разблокировать пользователя'),
  })

  const resetMutation = useMutation({
    mutationFn: (id: string) => api<{ newPassword: string; email: string }>(`/users/${id}/reset-password`, { method: 'POST' }),
    onSuccess: (result) => {
      setResetTarget(null)
      setGenerated({ password: result.newPassword, email: result.email })
      queryClient.invalidateQueries({ queryKey: ['users'] })
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось сбросить пароль'),
  })

  const rows = useMemo(() => usersQuery.data?.items ?? [], [usersQuery.data])
  const total = usersQuery.data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-56 max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Поиск по имени или email"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && applySearch()}
          />
        </div>
        {search && (
          <Button variant="ghost" onClick={() => { setSearchInput(''); setSearch(''); setPage(1) }}>
            Сбросить
          </Button>
        )}
        {canManage && (
          <Button className="ml-auto gap-2" onClick={() => setFormDialog({ open: true })}>
            <Plus className="h-4 w-4" />
            Добавить пользователя
          </Button>
        )}
      </div>

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Сотрудник</TableHead>
              <TableHead className="hidden md:table-cell">Роли</TableHead>
              <TableHead className="hidden lg:table-cell">Отдел</TableHead>
              <TableHead>Статус</TableHead>
              <TableHead className="hidden sm:table-cell">Последний вход</TableHead>
              {canManage && <TableHead className="w-12" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {usersQuery.isLoading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <TableRow key={i}>
                  {Array.from({ length: canManage ? 6 : 5 }).map((_, j) => (
                    <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
                  ))}
                </TableRow>
              ))
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                  {search ? 'Ничего не найдено' : 'Пользователей пока нет'}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((user) => (
                <TableRow key={user.id}>
                  <TableCell>
                    <div className="font-medium">{fullName(user)}{user.isSuperAdmin && <Badge variant="outline" className="ml-2">Суперадмин</Badge>}</div>
                    <div className="text-sm text-muted-foreground">{user.email}</div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <div className="flex flex-wrap gap-1">
                      {user.roles.length ? (
                        user.roles.map((r) => <Badge key={r.id} variant="secondary">{r.name}</Badge>)
                      ) : (
                        <span className="text-sm text-muted-foreground">—</span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="hidden lg:table-cell text-sm">{user.departmentName ?? '—'}</TableCell>
                  <TableCell>
                    {user.isActive ? (
                      <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">Активен</Badge>
                    ) : (
                      <Badge variant="destructive">Заблокирован</Badge>
                    )}
                  </TableCell>
                  <TableCell className="hidden sm:table-cell text-sm text-muted-foreground">
                    {user.lastLoginAt ? format(new Date(user.lastLoginAt), 'd MMM yyyy, HH:mm', { locale: ru }) : '—'}
                  </TableCell>
                  {canManage && (
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" aria-label="Действия">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-60">
                          <DropdownMenuItem onClick={() => setFormDialog({ open: true, user })}>
                            <UserCog className="h-4 w-4 mr-2" />
                            Редактировать
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setPermsUser(user)}>
                            <ShieldCheck className="h-4 w-4 mr-2" />
                            Индивидуальные права
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setSessionsUser(user)}>
                            <Clock className="h-4 w-4 mr-2" />
                            Сессии
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={() => setResetTarget(user)}>
                            Сбросить пароль
                          </DropdownMenuItem>
                          {user.isActive ? (
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onClick={() => setBlockTarget(user)}
                            >
                              Заблокировать
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem onClick={() => setUnblockTarget(user)}>
                              Разблокировать
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  )}
                </TableRow>
              ))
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
            <span className="text-sm px-2 py-1.5">
              {page} / {totalPages}
            </span>
            <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
              Вперёд
            </Button>
          </div>
        </div>
      )}

      <UserFormDialog
        open={formDialog.open}
        user={formDialog.user}
        onOpenChange={(open) => setFormDialog({ open })}
        onCreated={(password, email) => {
          setFormDialog({ open: false })
          if (password) setGenerated({ password, email })
          queryClient.invalidateQueries({ queryKey: ['users'] })
        }}
      />

      <UserPermissionsDialog user={permsUser} onOpenChange={(open) => !open && setPermsUser(null)} />
      <UserSessionsDialog user={sessionsUser} onOpenChange={(open) => !open && setSessionsUser(null)} />
      <GeneratedPasswordDialog data={generated} onOpenChange={(open) => !open && setGenerated(null)} />

      <AlertDialog open={!!blockTarget} onOpenChange={(open) => !open && setBlockTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Заблокировать пользователя?</AlertDialogTitle>
            <AlertDialogDescription>
              {blockTarget && `${fullName(blockTarget)} (${blockTarget.email})`} потеряет доступ к системе, все его сессии будут завершены.
              Впоследствии учётную запись можно разблокировать.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => blockTarget && blockMutation.mutate(blockTarget.id)}
            >
              Заблокировать
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!unblockTarget} onOpenChange={(open) => !open && setUnblockTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Разблокировать пользователя?</AlertDialogTitle>
            <AlertDialogDescription>
              {unblockTarget && `${fullName(unblockTarget)} (${unblockTarget.email})`} снова получит доступ к системе.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={() => unblockTarget && unblockMutation.mutate(unblockTarget.id)}>
              Разблокировать
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!resetTarget} onOpenChange={(open) => !open && setResetTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Сбросить пароль?</AlertDialogTitle>
            <AlertDialogDescription>
              Будет сгенерирован временный пароль для {resetTarget && fullName(resetTarget)}. Текущий пароль перестанет
              действовать, все сессии будут завершены. Новый пароль нужно показать сотруднику один раз.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={() => resetTarget && resetMutation.mutate(resetTarget.id)}>
              Сбросить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
