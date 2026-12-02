'use client'

// Раздел «Компании» (ТЗ §7): список, поиск, защита от дублей, корзина.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { format } from 'date-fns'
import { ru } from 'date-fns/locale'
import {
  ArrowDownUp,
  Building2,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  Undo2,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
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
import { useHashRoute } from '@/hooks/use-hash-route'
import { useUserOptions } from '@/components/contacts/reference-hooks'
import { CompanyFormDialog, type CompanyFormData } from '@/components/companies/company-form-dialog'

export interface CompanyRow {
  id: string
  name: string
  inn: string | null
  phone: string | null
  email: string | null
  website: string | null
  legalAddress: string | null
  physicalAddress: string | null
  comment: string | null
  responsibleId: string
  responsibleName: string
  deletedAt: string | null
  createdAt: string
  updatedAt: string
}

type SortKey = 'createdAt' | 'name' | 'updatedAt'

export function CompaniesView() {
  const hasPerm = useHasPerm()
  const { navigate } = useHashRoute()
  const queryClient = useQueryClient()

  const canCreate = hasPerm('companies', 'create')
  const canUpdate = hasPerm('companies', 'update')
  const canDelete = hasPerm('companies', 'delete')

  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [responsibleId, setResponsibleId] = useState('all')
  const [sort, setSort] = useState<SortKey>('createdAt')
  const [deleted, setDeleted] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editCompany, setEditCompany] = useState<CompanyRow | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<CompanyRow | null>(null)
  const [restoreTarget, setRestoreTarget] = useState<CompanyRow | null>(null)

  const { data: users } = useUserOptions()

  const pageSize = 25
  const companiesQuery = useQuery({
    queryKey: ['companies', page, search, responsibleId, sort, deleted],
    queryFn: () =>
      api<{ items: CompanyRow[]; total: number }>('/companies', {
        query: {
          page,
          pageSize,
          q: search || undefined,
          responsibleId: responsibleId !== 'all' ? responsibleId : undefined,
          sort,
          dir: sort === 'name' ? 'asc' : 'desc',
          deleted: deleted ? 'true' : undefined,
        },
      }),
  })

  function applySearch() {
    setPage(1)
    setSearch(searchInput.trim())
  }

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api(`/companies/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Компания перемещена в корзину')
      queryClient.invalidateQueries({ queryKey: ['companies'] })
      setDeleteTarget(null)
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось удалить компанию'),
  })

  const restoreMutation = useMutation({
    mutationFn: (id: string) => api(`/companies/${id}/restore`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Компания восстановлена')
      queryClient.invalidateQueries({ queryKey: ['companies'] })
      setRestoreTarget(null)
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось восстановить компанию'),
  })

  const rows = companiesQuery.data?.items ?? []
  const total = companiesQuery.data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const hasFilters = responsibleId !== 'all' || search

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-56 max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Поиск: название, ИНН, телефон, email"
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
        <Button variant={deleted ? 'default' : 'outline'} onClick={() => { setDeleted(!deleted); setPage(1) }}>
          <Trash2 className="h-4 w-4 mr-1" />
          Корзина{deleted ? ' (вкл.)' : ''}
        </Button>
        {canCreate && (
          <Button
            className="ml-auto gap-2"
            onClick={() => {
              setEditCompany(null)
              setFormOpen(true)
            }}
          >
            <Plus className="h-4 w-4" />
            Добавить компанию
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Фильтры:</span>
        <Select value={responsibleId} onValueChange={(v) => { setResponsibleId(v); setPage(1) }}>
          <SelectTrigger className="w-44"><SelectValue placeholder="Ответственный" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Все ответственные</SelectItem>
            {(users?.items ?? []).map((u) => (
              <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-1.5">
          <ArrowDownUp className="h-3.5 w-3.5 text-muted-foreground" />
          <Select value={sort} onValueChange={(v) => { setSort(v as SortKey); setPage(1) }}>
            <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="createdAt">По дате создания</SelectItem>
              <SelectItem value="name">По алфавиту</SelectItem>
              <SelectItem value="updatedAt">По дате изменения</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {hasFilters && (
          <Button variant="ghost" size="sm" onClick={() => { setResponsibleId('all'); setSearchInput(''); setSearch(''); setPage(1) }}>
            Сбросить фильтры
          </Button>
        )}
      </div>

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Компания</TableHead>
              <TableHead>Телефон</TableHead>
              <TableHead className="hidden md:table-cell">Email</TableHead>
              <TableHead className="hidden lg:table-cell">Сайт</TableHead>
              <TableHead className="hidden lg:table-cell">Ответственный</TableHead>
              <TableHead className="hidden sm:table-cell">Создан</TableHead>
              {(canUpdate || canDelete) && <TableHead className="w-12" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {companiesQuery.isLoading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <TableRow key={i}>
                  {Array.from({ length: 6 }).map((_, j) => (
                    <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
                  ))}
                </TableRow>
              ))
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-28 text-center text-muted-foreground">
                  {deleted
                    ? 'Корзина пуста'
                    : hasFilters
                      ? 'Ничего не найдено — измените поисковый запрос или фильтры'
                      : 'Компаний пока нет. Добавьте первую компанию'}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((company) => (
                <TableRow key={company.id} className={company.deletedAt ? 'opacity-60' : ''}>
                  <TableCell>
                    <button
                      className="font-medium hover:underline text-left flex items-center gap-2"
                      onClick={() => navigate(`/companies/${company.id}`)}
                    >
                      <Building2 className="h-4 w-4 text-muted-foreground shrink-0" />
                      {company.name}
                    </button>
                    {company.inn && <div className="text-sm text-muted-foreground mt-0.5">ИНН {company.inn}</div>}
                    {company.deletedAt && <Badge variant="destructive" className="mt-1">Удалена</Badge>}
                  </TableCell>
                  <TableCell className="text-sm">{company.phone ?? '—'}</TableCell>
                  <TableCell className="hidden md:table-cell text-sm">{company.email ?? '—'}</TableCell>
                  <TableCell className="hidden lg:table-cell text-sm">{company.website ?? '—'}</TableCell>
                  <TableCell className="hidden lg:table-cell text-sm">{company.responsibleName}</TableCell>
                  <TableCell className="hidden sm:table-cell text-sm text-muted-foreground">
                    {format(new Date(company.createdAt), 'd MMM yyyy', { locale: ru })}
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
                          <DropdownMenuItem onClick={() => navigate(`/companies/${company.id}`)}>
                            Открыть карточку
                          </DropdownMenuItem>
                          {canUpdate && !company.deletedAt && (
                            <DropdownMenuItem
                              onClick={() => {
                                setEditCompany(company)
                                setFormOpen(true)
                              }}
                            >
                              <Pencil className="h-4 w-4 mr-2" />
                              Редактировать
                            </DropdownMenuItem>
                          )}
                          {canDelete && !company.deletedAt && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={() => setDeleteTarget(company)}
                              >
                                <Trash2 className="h-4 w-4 mr-2" />
                                Удалить
                              </DropdownMenuItem>
                            </>
                          )}
                          {canDelete && !!company.deletedAt && (
                            <DropdownMenuItem onClick={() => setRestoreTarget(company)}>
                              <Undo2 className="h-4 w-4 mr-2" />
                              Восстановить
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

      <CompanyFormDialog
        open={formOpen}
        company={editCompany ? toFormData(editCompany) : undefined}
        onOpenChange={setFormOpen}
      />

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить компанию?</AlertDialogTitle>
            <AlertDialogDescription>
              Компания «{deleteTarget?.name}» будет перемещена в корзину. Связанные контакты, лиды и сделки
              сохранятся; компанию можно восстановить.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!restoreTarget} onOpenChange={(open) => !open && setRestoreTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Восстановить компанию?</AlertDialogTitle>
            <AlertDialogDescription>
              Компания «{restoreTarget?.name}» снова появится в общем списке. Если её ИНН занят другой активной
              компанией, восстановление будет отклонено.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={() => restoreTarget && restoreMutation.mutate(restoreTarget.id)}>
              Восстановить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function toFormData(c: CompanyRow): CompanyFormData {
  return {
    id: c.id,
    name: c.name,
    inn: c.inn,
    phone: c.phone,
    email: c.email,
    website: c.website,
    legalAddress: c.legalAddress,
    physicalAddress: c.physicalAddress,
    comment: c.comment,
    responsibleId: c.responsibleId,
  }
}
