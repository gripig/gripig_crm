'use client'

// Карточка компании (ТЗ §7): основная информация, связанные контакты, лиды, сделки, история.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { format } from 'date-fns'
import { ru } from 'date-fns/locale'
import {
  ArrowLeft,
  Building2,
  Globe,
  History,
  Loader2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Trash2,
  Undo2,
  UserRound,
  Users,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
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
import { CompanyFormDialog, type CompanyFormData } from '@/components/companies/company-form-dialog'
import type { CompanyRow } from '@/components/companies/companies-view'

interface HistoryEntry {
  id: string
  action: string
  field: string | null
  oldValue: string | null
  newValue: string | null
  actorName: string
  createdAt: string
}

const ACTION_LABELS: Record<string, string> = {
  created: 'Создана',
  updated: 'Изменена',
  deleted: 'Удалена',
  restored: 'Восстановлена',
}

const FIELD_LABELS: Record<string, string> = {
  name: 'Название',
  inn: 'ИНН',
  phone: 'Телефон',
  email: 'Email',
  website: 'Сайт',
  legalAddress: 'Юридический адрес',
  physicalAddress: 'Фактический адрес',
  comment: 'Комментарий',
  responsibleId: 'Ответственный',
}

export function CompanyCardView({ companyId }: { companyId: string }) {
  const hasPerm = useHasPerm()
  const { navigate } = useHashRoute()
  const queryClient = useQueryClient()
  const canUpdate = hasPerm('companies', 'update')
  const canDelete = hasPerm('companies', 'delete')

  const [editOpen, setEditOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  const cardQuery = useQuery({
    queryKey: ['company', companyId],
    queryFn: () =>
      api<{
        company: CompanyRow
        contacts: { id: string; name: string; position: string | null; phone: string | null; email: string | null; responsibleName: string }[]
        contactsCount: number
        leads: { id: string; title: string; statusName: string; statusColor: string; createdAt: string }[]
        deals: { id: string; title: string; stageName: string; stageColor: string; createdAt: string }[]
      }>(`/companies/${companyId}`),
    retry: false,
  })

  const historyQuery = useQuery({
    queryKey: ['history', 'COMPANY', companyId],
    queryFn: () => api<{ items: HistoryEntry[] }>('/history', { query: { entityType: 'COMPANY', entityId: companyId, pageSize: 20 } }),
    enabled: !!cardQuery.data,
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api(`/companies/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Компания перемещена в корзину')
      queryClient.invalidateQueries({ queryKey: ['companies'] })
      setDeleteOpen(false)
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось удалить компанию'),
  })

  const restoreMutation = useMutation({
    mutationFn: (id: string) => api(`/companies/${id}/restore`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Компания восстановлена')
      queryClient.invalidateQueries({ queryKey: ['company', companyId] })
      queryClient.invalidateQueries({ queryKey: ['companies'] })
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось восстановить компанию'),
  })

  if (cardQuery.isLoading) {
    return (
      <div className="space-y-4 max-w-4xl">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    )
  }

  if (cardQuery.isError || !cardQuery.data) {
    return (
      <div className="rounded-lg border bg-muted/30 p-8 text-center max-w-4xl">
        <p className="text-lg font-medium">Компания не найдена</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Возможно, она удалена или недоступна по правам.
        </p>
        <Button variant="outline" className="mt-4" onClick={() => navigate('/companies')}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          К списку компаний
        </Button>
      </div>
    )
  }

  const company = cardQuery.data.company

  return (
    <div className="max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => navigate('/companies')}>
          <ArrowLeft className="h-4 w-4 mr-1" />
          Компании
        </Button>
        <div className="ml-auto flex gap-2">
          {canUpdate && !company.deletedAt && (
            <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
              <Pencil className="h-4 w-4 mr-1" />
              Редактировать
            </Button>
          )}
          {canDelete && !company.deletedAt && (
            <Button variant="outline" size="sm" className="text-destructive" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="h-4 w-4 mr-1" />
              Удалить
            </Button>
          )}
          {canDelete && !!company.deletedAt && (
            <Button
              variant="outline"
              size="sm"
              disabled={restoreMutation.isPending}
              onClick={() => restoreMutation.mutate(company.id)}
            >
              {restoreMutation.isPending ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Undo2 className="h-4 w-4 mr-1" />}
              Восстановить
            </Button>
          )}
        </div>
      </div>

      <Card>
        <CardHeader className="pb-4">
          <div className="flex items-start gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
              <Building2 className="h-6 w-6 text-primary" />
            </div>
            <div>
              <CardTitle className="flex items-center gap-2 text-xl">
                {company.name}
                {company.deletedAt && <Badge variant="destructive">В корзине</Badge>}
              </CardTitle>
              {company.inn && <p className="text-sm text-muted-foreground mt-0.5">ИНН {company.inn}</p>}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <InfoRow
              icon={<Phone className="h-4 w-4" />}
              label="Телефон"
              value={
                company.phone ? (
                  <a className="hover:underline" href={`tel:${company.phone.replace(/[^+\d]/g, '')}`}>{company.phone}</a>
                ) : null
              }
            />
            <InfoRow
              icon={<Mail className="h-4 w-4" />}
              label="Email"
              value={
                company.email ? (
                  <a className="hover:underline" href={`mailto:${company.email}`}>{company.email}</a>
                ) : null
              }
            />
            <InfoRow
              icon={<Globe className="h-4 w-4" />}
              label="Сайт"
              value={
                company.website ? (
                  <a className="hover:underline" href={company.website.startsWith('http') ? company.website : `https://${company.website}`} target="_blank" rel="noreferrer">
                    {company.website}
                  </a>
                ) : null
              }
            />
            <InfoRow icon={<UserRound className="h-4 w-4" />} label="Ответственный" value={company.responsibleName} />
            <InfoRow
              icon={<MapPin className="h-4 w-4" />}
              label="Юридический адрес"
              value={company.legalAddress}
            />
            <InfoRow
              icon={<MapPin className="h-4 w-4" />}
              label="Фактический адрес"
              value={company.physicalAddress}
            />
            <InfoRow
              icon={null}
              label="Создана"
              value={format(new Date(company.createdAt), 'd MMMM yyyy, HH:mm', { locale: ru })}
            />
            <InfoRow
              icon={null}
              label="Изменена"
              value={format(new Date(company.updatedAt), 'd MMMM yyyy, HH:mm', { locale: ru })}
            />
          </div>
          {company.comment && (
            <>
              <Separator />
              <div>
                <div className="text-sm font-medium mb-1">Комментарий</div>
                <p className="text-sm text-muted-foreground whitespace-pre-wrap">{company.comment}</p>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="h-4 w-4" />
            Контакты компании ({cardQuery.data.contactsCount})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {cardQuery.data.contacts.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              У компании пока нет контактов. Добавьте контакт в разделе «Контакты», указав эту компанию.
            </p>
          ) : (
            <ul className="space-y-2">
              {cardQuery.data.contacts.map((c) => (
                <li key={c.id}>
                  <button
                    className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-md border p-2.5 text-left text-sm hover:bg-accent/50"
                    onClick={() => navigate(`/contacts/${c.id}`)}
                  >
                    <UserRound className="h-4 w-4 text-muted-foreground shrink-0" />
                    <span className="font-medium">{c.name}</span>
                    {c.position && <span className="text-muted-foreground">{c.position}</span>}
                    <span className="ml-auto text-xs text-muted-foreground">
                      {[c.phone, c.email].filter(Boolean).join(' · ') || ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <RelatedList
          title="Связанные лиды"
          emptyText="Связанных лидов пока нет"
          items={cardQuery.data.leads.map((l) => ({
            id: l.id,
            title: l.title,
            meta: l.statusName,
            metaColor: l.statusColor,
          }))}
          targetPath="leads"
        />
        <RelatedList
          title="Связанные сделки"
          emptyText="Связанных сделок пока нет"
          items={cardQuery.data.deals.map((d) => ({
            id: d.id,
            title: d.title,
            meta: d.stageName,
            metaColor: d.stageColor,
          }))}
          targetPath="deals"
        />
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="h-4 w-4" />
            История изменений
          </CardTitle>
        </CardHeader>
        <CardContent>
          {historyQuery.isLoading ? (
            <Skeleton className="h-16 w-full" />
          ) : (historyQuery.data?.items.length ?? 0) === 0 ? (
            <p className="text-sm text-muted-foreground">Изменения пока не зафиксированы</p>
          ) : (
            <ol className="space-y-3">
              {historyQuery.data!.items.map((entry) => (
                <li key={entry.id} className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  <span className="text-muted-foreground w-36 shrink-0">
                    {format(new Date(entry.createdAt), 'd MMM yyyy, HH:mm', { locale: ru })}
                  </span>
                  <span className="font-medium">{entry.actorName}</span>
                  <span>
                    {ACTION_LABELS[entry.action] ?? entry.action}
                    {entry.field && (
                      <>
                        {':'}
                        {' '}
                        <span className="text-muted-foreground">
                          {FIELD_LABELS[entry.field] ?? entry.field}
                          {entry.oldValue && ` (${entry.oldValue})`}
                          {entry.newValue && ` → ${entry.newValue}`}
                        </span>
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>

      <CompanyFormDialog
        open={editOpen}
        company={company as CompanyFormData}
        onOpenChange={setEditOpen}
      />

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить компанию?</AlertDialogTitle>
            <AlertDialogDescription>
              Компания «{company.name}» будет перемещена в корзину. Связанные контакты, лиды и сделки
              сохранятся; компанию можно восстановить.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => deleteMutation.mutate(company.id)}
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function InfoRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <div className="mt-0.5 text-muted-foreground">{icon ?? <span className="inline-block h-4 w-4" />}</div>
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="text-sm break-words">{value ?? <span className="text-muted-foreground">—</span>}</div>
      </div>
    </div>
  )
}

interface RelatedItem {
  id: string
  title: string
  meta: string
  metaColor: string
}

function RelatedList({
  title,
  items,
  emptyText,
  targetPath,
}: {
  title: string
  items: RelatedItem[]
  emptyText: string
  targetPath: string
}) {
  const { navigate } = useHashRoute()
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{emptyText}</p>
        ) : (
          <ul className="space-y-2">
            {items.map((item) => (
              <li key={item.id}>
                <button
                  className="flex w-full items-center gap-2 rounded-md border p-2 text-left text-sm hover:bg-accent/50"
                  onClick={() => navigate(`/${targetPath}/${item.id}`)}
                >
                  <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: item.metaColor }} />
                  <span className="font-medium truncate">{item.title}</span>
                  <span className="text-xs text-muted-foreground ml-auto shrink-0">{item.meta}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
