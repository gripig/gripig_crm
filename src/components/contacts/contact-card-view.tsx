'use client'

// Карточка контакта (ТЗ §6): основная информация, связанные лиды и сделки, история изменений.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { format } from 'date-fns'
import { ru } from 'date-fns/locale'
import {
  ArrowLeft,
  Building2,
  History,
  Loader2,
  Mail,
  Pencil,
  Phone,
  Trash2,
  Undo2,
  UserRound,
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
import { ContactFormDialog, type ContactFormData } from '@/components/contacts/contact-form-dialog'
import type { ContactRow } from '@/components/contacts/contacts-view'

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
  created: 'Создан',
  updated: 'Изменён',
  deleted: 'Удалён',
  restored: 'Восстановлен',
  merged: 'Объединён',
}

const FIELD_LABELS: Record<string, string> = {
  firstName: 'Имя',
  lastName: 'Фамилия',
  middleName: 'Отчество',
  phone: 'Телефон',
  email: 'Email',
  companyId: 'Компания',
  position: 'Должность',
  comment: 'Комментарий',
  sourceId: 'Источник',
  responsibleId: 'Ответственный',
}

export function ContactCardView({ contactId }: { contactId: string }) {
  const hasPerm = useHasPerm()
  const { navigate } = useHashRoute()
  const queryClient = useQueryClient()
  const canUpdate = hasPerm('contacts', 'update')
  const canDelete = hasPerm('contacts', 'delete')

  const [editOpen, setEditOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  const cardQuery = useQuery({
    queryKey: ['contact', contactId],
    queryFn: () =>
      api<{
        contact: ContactRow
        leads: { id: string; title: string; statusName: string; statusColor: string; createdAt: string }[]
        deals: { id: string; title: string; stageName: string; stageColor: string; createdAt: string }[]
        leadsCount: number
        dealsCount: number
      }>(`/contacts/${contactId}`),
    retry: false,
  })

  const historyQuery = useQuery({
    queryKey: ['history', 'CONTACT', contactId],
    queryFn: () => api<{ items: HistoryEntry[] }>(`/history`, { query: { entityType: 'CONTACT', entityId: contactId, pageSize: 20 } }),
    enabled: !!cardQuery.data,
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api(`/contacts/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Контакт перемещён в корзину')
      queryClient.invalidateQueries({ queryKey: ['contacts'] })
      setDeleteOpen(false)
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось удалить контакт'),
  })

  const restoreMutation = useMutation({
    mutationFn: (id: string) => api(`/contacts/${id}/restore`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Контакт восстановлен')
      queryClient.invalidateQueries({ queryKey: ['contact', contactId] })
      queryClient.invalidateQueries({ queryKey: ['contacts'] })
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось восстановить контакт'),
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
        <p className="text-lg font-medium">Контакт не найден</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Возможно, он удалён, объединён с другим контактом или недоступен по правам.
        </p>
        <Button variant="outline" className="mt-4" onClick={() => navigate('/contacts')}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          К списку контактов
        </Button>
      </div>
    )
  }

  const contact = cardQuery.data.contact
  const name = [contact.lastName, contact.firstName, contact.middleName].filter(Boolean).join(' ')

  return (
    <div className="max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => navigate('/contacts')}>
          <ArrowLeft className="h-4 w-4 mr-1" />
          Контакты
        </Button>
        <div className="ml-auto flex gap-2">
          {canUpdate && !contact.deletedAt && !contact.mergedIntoId && (
            <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
              <Pencil className="h-4 w-4 mr-1" />
              Редактировать
            </Button>
          )}
          {canDelete && !contact.deletedAt && !contact.mergedIntoId && (
            <Button variant="outline" size="sm" className="text-destructive" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="h-4 w-4 mr-1" />
              Удалить
            </Button>
          )}
          {canDelete && !!contact.deletedAt && (
            <Button
              variant="outline"
              size="sm"
              disabled={restoreMutation.isPending}
              onClick={() => restoreMutation.mutate(contact.id)}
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
              <UserRound className="h-6 w-6 text-primary" />
            </div>
            <div>
              <CardTitle className="flex items-center gap-2 text-xl">
                {name}
                {contact.mergedIntoId && <Badge variant="outline">Объединён с другим контактом</Badge>}
                {contact.deletedAt && <Badge variant="destructive">В корзине</Badge>}
              </CardTitle>
              {contact.position && <p className="text-sm text-muted-foreground mt-0.5">{contact.position}</p>}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <InfoRow
              icon={<Phone className="h-4 w-4" />}
              label="Телефон"
              value={
                contact.phone ? (
                  <a className="hover:underline" href={`tel:${contact.phone.replace(/[^+\d]/g, '')}`}>{contact.phone}</a>
                ) : null
              }
            />
            <InfoRow
              icon={<Mail className="h-4 w-4" />}
              label="Email"
              value={
                contact.email ? (
                  <a className="hover:underline" href={`mailto:${contact.email}`}>{contact.email}</a>
                ) : null
              }
            />
            <InfoRow
              icon={<Building2 className="h-4 w-4" />}
              label="Компания"
              value={
                contact.companyId ? (
                  <button className="hover:underline text-primary" onClick={() => navigate(`/companies/${contact.companyId}`)}>
                    {contact.companyName}
                  </button>
                ) : null
              }
            />
            <InfoRow icon={<UserRound className="h-4 w-4" />} label="Ответственный" value={contact.responsibleName} />
            <InfoRow icon={null} label="Источник" value={contact.sourceName} />
            <InfoRow
              icon={null}
              label="Создан"
              value={format(new Date(contact.createdAt), 'd MMMM yyyy, HH:mm', { locale: ru })}
            />
            <InfoRow
              icon={null}
              label="Изменён"
              value={format(new Date(contact.updatedAt), 'd MMMM yyyy, HH:mm', { locale: ru })}
            />
          </div>
          {contact.comment && (
            <>
              <Separator />
              <div>
                <div className="text-sm font-medium mb-1">Комментарий</div>
                <p className="text-sm text-muted-foreground whitespace-pre-wrap">{contact.comment}</p>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <RelatedList
          title={`Связанные лиды (${cardQuery.data.leadsCount})`}
          emptyText="Связанных лидов пока нет — они появятся после создания лида с этим контактом"
          items={cardQuery.data.leads.map((l) => ({
            id: l.id,
            title: l.title,
            meta: l.statusName,
            metaColor: l.statusColor,
            date: l.createdAt,
          }))}
          targetPath="leads"
        />
        <RelatedList
          title={`Связанные сделки (${cardQuery.data.dealsCount})`}
          emptyText="Связанных сделок пока нет — они появятся после конвертации лида или создания сделки"
          items={cardQuery.data.deals.map((d) => ({
            id: d.id,
            title: d.title,
            meta: d.stageName,
            metaColor: d.stageColor,
            date: d.createdAt,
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

      <ContactFormDialog
        open={editOpen}
        contact={contact as ContactFormData}
        onOpenChange={setEditOpen}
      />

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить контакт?</AlertDialogTitle>
            <AlertDialogDescription>
              Контакт «{name}» будет перемещён в корзину и исчезнет из списков. Связанные лиды и сделки
              сохранятся, контакт можно восстановить.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => deleteMutation.mutate(contact.id)}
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
  date: string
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
