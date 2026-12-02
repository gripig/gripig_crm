'use client'

// Раздел «Контакты» (ТЗ §6): список, поиск, фильтры, сортировка, корзина, импорт/экспорт.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { format } from 'date-fns'
import { ru } from 'date-fns/locale'
import {
  ArrowDownUp,
  Download,
  MoreHorizontal,
  Merge,
  Pencil,
  Plus,
  Search,
  Trash2,
  Undo2,
  Upload,
  UserRound,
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
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { api, ApiClientError } from '@/lib/api-client'
import { useHasPerm } from '@/hooks/use-session'
import { useHashRoute } from '@/hooks/use-hash-route'
import { useSourceOptions, useUserOptions, useCompanyOptions } from '@/components/contacts/reference-hooks'
import { ContactFormDialog, type ContactFormData } from '@/components/contacts/contact-form-dialog'
import { MergeDialog } from '@/components/contacts/merge-dialog'
import { ImportWizardDialog } from '@/components/contacts/import-wizard'

export interface ContactRow {
  id: string
  firstName: string
  lastName: string | null
  middleName: string | null
  phone: string | null
  email: string | null
  companyId: string | null
  companyName: string | null
  position: string | null
  comment: string | null
  sourceId: string | null
  sourceName: string | null
  responsibleId: string
  responsibleName: string
  mergedIntoId: string | null
  deletedAt: string | null
  createdAt: string
  updatedAt: string
}

export function contactFullName(c: { firstName: string; lastName?: string | null; middleName?: string | null }): string {
  return [c.lastName, c.firstName, c.middleName].filter(Boolean).join(' ')
}

type SortKey = 'createdAt' | 'name' | 'updatedAt'

export function ContactsView() {
  const hasPerm = useHasPerm()
  const { navigate } = useHashRoute()
  const queryClient = useQueryClient()

  const canCreate = hasPerm('contacts', 'create')
  const canUpdate = hasPerm('contacts', 'update')
  const canDelete = hasPerm('contacts', 'delete')
  const canMerge = hasPerm('contacts', 'bulk')
  const canImport = hasPerm('contacts', 'import')
  const canExport = hasPerm('contacts', 'export')

  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [companyId, setCompanyId] = useState('all')
  const [responsibleId, setResponsibleId] = useState('all')
  const [sourceId, setSourceId] = useState('all')
  const [sort, setSort] = useState<SortKey>('createdAt')
  const [deleted, setDeleted] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editContact, setEditContact] = useState<ContactRow | null>(null)
  const [mergeContact, setMergeContact] = useState<ContactRow | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ContactRow | null>(null)
  const [restoreTarget, setRestoreTarget] = useState<ContactRow | null>(null)
  const [importOpen, setImportOpen] = useState(false)

  const { data: users } = useUserOptions()
  const { data: sources } = useSourceOptions()
  const { data: companyOptions } = useCompanyOptions('')

  const pageSize = 25
  const contactsQuery = useQuery({
    queryKey: ['contacts', page, search, companyId, responsibleId, sourceId, sort, deleted],
    queryFn: () =>
      api<{ items: ContactRow[]; total: number }>('/contacts', {
        query: {
          page,
          pageSize,
          q: search || undefined,
          companyId: companyId !== 'all' ? companyId : undefined,
          responsibleId: responsibleId !== 'all' ? responsibleId : undefined,
          sourceId: sourceId !== 'all' ? sourceId : undefined,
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
    mutationFn: (id: string) => api(`/contacts/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Контакт перемещён в корзину. Его можно восстановить')
      queryClient.invalidateQueries({ queryKey: ['contacts'] })
      setDeleteTarget(null)
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось удалить контакт'),
  })

  const restoreMutation = useMutation({
    mutationFn: (id: string) => api(`/contacts/${id}/restore`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Контакт восстановлен')
      queryClient.invalidateQueries({ queryKey: ['contacts'] })
      setRestoreTarget(null)
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось восстановить контакт'),
  })

  const rows = contactsQuery.data?.items ?? []
  const total = contactsQuery.data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const hasFilters = companyId !== 'all' || responsibleId !== 'all' || sourceId !== 'all' || search

  function resetFilters() {
    setCompanyId('all')
    setResponsibleId('all')
    setSourceId('all')
    setSearchInput('')
    setSearch('')
    setPage(1)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-56 max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Поиск: ФИО, телефон, email, компания"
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
        {canImport && (
          <Button variant="outline" onClick={() => setImportOpen(true)}>
            <Upload className="h-4 w-4 mr-1" />
            Импорт
          </Button>
        )}
        {canExport && (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="outline" asChild>
                  <a href="/api/v1/contacts/export?format=xlsx" download>
                    <Download className="h-4 w-4" />
                  </a>
                </Button>
              </TooltipTrigger>
              <TooltipContent>Экспорт в Excel</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}
        {canCreate && (
          <Button
            className="ml-auto gap-2"
            onClick={() => {
              setEditContact(null)
              setFormOpen(true)
            }}
          >
            <Plus className="h-4 w-4" />
            Добавить контакт
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Фильтры:</span>
        <Select value={companyId} onValueChange={(v) => { setCompanyId(v); setPage(1) }}>
          <SelectTrigger className="w-44"><SelectValue placeholder="Компания" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Все компании</SelectItem>
            <SelectItem value="none">Без компании</SelectItem>
            {(companyOptions ?? []).map((c) => (
              <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={responsibleId} onValueChange={(v) => { setResponsibleId(v); setPage(1) }}>
          <SelectTrigger className="w-44"><SelectValue placeholder="Ответственный" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Все ответственные</SelectItem>
            {(users?.items ?? []).map((u) => (
              <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sourceId} onValueChange={(v) => { setSourceId(v); setPage(1) }}>
          <SelectTrigger className="w-40"><SelectValue placeholder="Источник" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Все источники</SelectItem>
            {(sources?.items ?? []).map((s) => (
              <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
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
          <Button variant="ghost" size="sm" onClick={resetFilters}>
            Сбросить фильтры
          </Button>
        )}
      </div>

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Контакт</TableHead>
              <TableHead>Телефон</TableHead>
              <TableHead className="hidden md:table-cell">Email</TableHead>
              <TableHead className="hidden lg:table-cell">Должность</TableHead>
              <TableHead className="hidden lg:table-cell">Ответственный</TableHead>
              <TableHead className="hidden sm:table-cell">Создан</TableHead>
              {(canUpdate || canDelete || canMerge) && <TableHead className="w-12" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {contactsQuery.isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  {Array.from({ length: 6 }).map((_, j) => (
                    <TableCell key={j}><Skeleton className="h-4 w-full" /></TableCell>
                  ))}
                </TableRow>
              ))
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-28 text-center">
                  <div className="text-muted-foreground">
                    {deleted
                      ? 'Корзина пуста'
                      : hasFilters
                        ? 'Ничего не найдено — измените поисковый запрос или фильтры'
                        : total === 0 && canCreate
                          ? 'Контактов пока нет. Добавьте первый контакт или импортируйте базу из Excel/CSV'
                          : 'Ничего не найдено'}
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              rows.map((c) => (
                <TableRow key={c.id} className={c.deletedAt ? 'opacity-60' : ''}>
                  <TableCell>
                    <button
                      className="font-medium hover:underline text-left flex items-center gap-2"
                      onClick={() => navigate(`/contacts/${c.id}`)}
                    >
                      <UserRound className="h-4 w-4 text-muted-foreground shrink-0" />
                      {contactFullName(c)}
                    </button>
                    {c.companyName && <div className="text-sm text-muted-foreground mt-0.5">{c.companyName}</div>}
                    {c.mergedIntoId && <Badge variant="outline" className="mt-1">Объединён</Badge>}
                    {c.deletedAt && <Badge variant="destructive" className="mt-1">Удалён</Badge>}
                  </TableCell>
                  <TableCell className="text-sm">{c.phone ?? '—'}</TableCell>
                  <TableCell className="hidden md:table-cell text-sm">{c.email ?? '—'}</TableCell>
                  <TableCell className="hidden lg:table-cell text-sm">{c.position ?? '—'}</TableCell>
                  <TableCell className="hidden lg:table-cell text-sm">{c.responsibleName}</TableCell>
                  <TableCell className="hidden sm:table-cell text-sm text-muted-foreground">
                    {format(new Date(c.createdAt), 'd MMM yyyy', { locale: ru })}
                  </TableCell>
                  {(canUpdate || canDelete || canMerge) && (
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" aria-label="Действия">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-52">
                          <DropdownMenuItem onClick={() => navigate(`/contacts/${c.id}`)}>
                            Открыть карточку
                          </DropdownMenuItem>
                          {canUpdate && !c.deletedAt && !c.mergedIntoId && (
                            <DropdownMenuItem
                              onClick={() => {
                                setEditContact(c)
                                setFormOpen(true)
                              }}
                            >
                              <Pencil className="h-4 w-4 mr-2" />
                              Редактировать
                            </DropdownMenuItem>
                          )}
                          {canMerge && !c.deletedAt && !c.mergedIntoId && (
                            <DropdownMenuItem onClick={() => setMergeContact(c)}>
                              <Merge className="h-4 w-4 mr-2" />
                              Объединить дубль
                            </DropdownMenuItem>
                          )}
                          {canDelete && !c.deletedAt && !c.mergedIntoId && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={() => setDeleteTarget(c)}
                              >
                                <Trash2 className="h-4 w-4 mr-2" />
                                Удалить
                              </DropdownMenuItem>
                            </>
                          )}
                          {canDelete && !!c.deletedAt && !c.mergedIntoId && (
                            <DropdownMenuItem onClick={() => setRestoreTarget(c)}>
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

      <ContactFormDialog
        open={formOpen}
        contact={editContact ? toFormData(editContact) : undefined}
        onOpenChange={setFormOpen}
      />
      {mergeContact && (
        <MergeDialog
          open={!!mergeContact}
          contact={{ ...mergeContact, name: contactFullName(mergeContact) }}
          onOpenChange={(open) => !open && setMergeContact(null)}
        />
      )}
      <ImportWizardDialog open={importOpen} onOpenChange={setImportOpen} />

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить контакт?</AlertDialogTitle>
            <AlertDialogDescription>
              Контакт «{deleteTarget && contactFullName(deleteTarget)}» будет перемещён в корзину. Его можно
              восстановить в любое время; связанные лиды и сделки сохранятся.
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
            <AlertDialogTitle>Восстановить контакт?</AlertDialogTitle>
            <AlertDialogDescription>
              Контакт «{restoreTarget && contactFullName(restoreTarget)}» снова появится в общем списке. Если
              его телефон занят другим активным контактом, восстановление потребует освободить номер.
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

function toFormData(c: ContactRow): ContactFormData {
  return {
    id: c.id,
    firstName: c.firstName,
    lastName: c.lastName,
    middleName: c.middleName,
    phone: c.phone,
    email: c.email,
    companyId: c.companyId,
    position: c.position,
    comment: c.comment,
    sourceId: c.sourceId,
    responsibleId: c.responsibleId,
  }
}
