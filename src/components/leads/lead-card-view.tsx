'use client'

// Карточка лида (ТЗ §8.3): информация, комментарии, дела, сделки, история,
// кнопка «Создать сделку» (конвертация).

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { format } from 'date-fns'
import { ru } from 'date-fns/locale'
import {
  ArrowLeft,
  ArrowRightLeft,
  Building2,
  CalendarClock,
  History,
  Loader2,
  Mail,
  MessageSquarePlus,
  Pencil,
  Phone,
  Send,
  Tag,
  Trash2,
  Undo2,
  UserRound,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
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
import { useSession, useHasPerm } from '@/hooks/use-session'
import { useHashRoute } from '@/hooks/use-hash-route'
import { LeadFormDialog } from '@/components/leads/lead-form-dialog'
import { ConvertDialog } from '@/components/leads/convert-dialog'
import { ActivityListBlock } from '@/components/activities/activity-list-block'
import type { LeadRow } from '@/components/leads/lead-types'

interface HistoryEntry {
  id: string
  action: string
  field: string | null
  oldValue: string | null
  newValue: string | null
  actorName: string
  createdAt: string
}

interface CommentItem {
  id: string
  body: string
  authorId: string
  authorName: string
  createdAt: string
  isMine: boolean
}

const FIELD_LABELS: Record<string, string> = {
  title: 'Название',
  clientName: 'Имя клиента',
  phone: 'Телефон',
  email: 'Email',
  companyName: 'Компания',
  comment: 'Комментарий',
  sourceId: 'Источник',
  statusId: 'Этап',
  responsibleId: 'Ответственный',
  'массовое изменение': 'массовое изменение',
}

const ACTION_LABELS: Record<string, string> = {
  created: 'Создан',
  updated: 'Изменён',
  deleted: 'Удалён',
  restored: 'Восстановлен',
  status_changed: 'Смена этапа',
  responsible_changed: 'Смена ответственного',
  converted: 'Конвертирован',
  comment_added: 'Комментарий',
}

export function LeadCardView({ leadId }: { leadId: string }) {
  const hasPerm = useHasPerm()
  const { data: session } = useSession()
  const { navigate } = useHashRoute()
  const queryClient = useQueryClient()
  const canUpdate = hasPerm('leads', 'update')
  const canDelete = hasPerm('leads', 'delete')

  const [editOpen, setEditOpen] = useState(false)
  const [convertOpen, setConvertOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [commentText, setCommentText] = useState('')

  const cardQuery = useQuery({
    queryKey: ['lead', leadId],
    queryFn: () =>
      api<{
        lead: LeadRow
        deals: { id: string; title: string; amount: string | null; stageName: string; stageColor: string; createdAt: string }[]
        activities: { id: string; title: string; typeName: string; startAt: string; status: string; responsibleName: string }[]
      }>(`/leads/${leadId}`),
    retry: false,
  })

  const historyQuery = useQuery({
    queryKey: ['history', 'LEAD', leadId],
    queryFn: () => api<{ items: HistoryEntry[] }>('/history', { query: { entityType: 'LEAD', entityId: leadId, pageSize: 20 } }),
    enabled: !!cardQuery.data,
  })

  const commentsQuery = useQuery({
    queryKey: ['comments', 'LEAD', leadId],
    queryFn: () => api<{ items: CommentItem[] }>('/comments', { query: { entityType: 'LEAD', entityId: leadId } }),
    enabled: !!cardQuery.data,
  })

  const addCommentMutation = useMutation({
    mutationFn: (text: string) =>
      api('/comments', { method: 'POST', body: { entityType: 'LEAD', entityId: leadId, body: text } }),
    onSuccess: () => {
      setCommentText('')
      queryClient.invalidateQueries({ queryKey: ['comments', 'LEAD', leadId] })
      queryClient.invalidateQueries({ queryKey: ['history'] })
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось добавить комментарий'),
  })

  const deleteCommentMutation = useMutation({
    mutationFn: (id: string) => api(`/comments/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['comments', 'LEAD', leadId] })
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось удалить комментарий'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api(`/leads/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Лид перемещён в корзину')
      queryClient.invalidateQueries({ queryKey: ['leads-kanban'] })
      setDeleteOpen(false)
      navigate('/leads')
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось удалить лид'),
  })

  const restoreMutation = useMutation({
    mutationFn: (id: string) => api(`/leads/${id}/restore`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Лид восстановлен')
      queryClient.invalidateQueries({ queryKey: ['lead', leadId] })
      queryClient.invalidateQueries({ queryKey: ['leads-kanban'] })
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось восстановить лид'),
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
        <p className="text-lg font-medium">Лид не найден</p>
        <p className="mt-1 text-sm text-muted-foreground">Возможно, он удалён или недоступен по правам.</p>
        <Button variant="outline" className="mt-4" onClick={() => navigate('/leads')}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          К доске лидов
        </Button>
      </div>
    )
  }

  const lead = cardQuery.data.lead

  return (
    <div className="max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => navigate('/leads')}>
          <ArrowLeft className="h-4 w-4 mr-1" />
          Лиды
        </Button>
        <div className="ml-auto flex gap-2">
          {canUpdate && !lead.convertedAt && !lead.deletedAt && (
            <Button size="sm" onClick={() => setConvertOpen(true)}>
              <ArrowRightLeft className="h-4 w-4 mr-1" />
              Создать сделку
            </Button>
          )}
          {canUpdate && !lead.deletedAt && (
            <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
              <Pencil className="h-4 w-4 mr-1" />
              Редактировать
            </Button>
          )}
          {canDelete && !lead.deletedAt && (
            <Button variant="outline" size="sm" className="text-destructive" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="h-4 w-4 mr-1" />
              Удалить
            </Button>
          )}
          {canDelete && !!lead.deletedAt && (
            <Button
              variant="outline"
              size="sm"
              disabled={restoreMutation.isPending}
              onClick={() => restoreMutation.mutate(lead.id)}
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
              <CardTitle className="flex flex-wrap items-center gap-2 text-xl">
                {lead.title}
                <Badge className="border-transparent" style={{ backgroundColor: `${lead.statusColor}22`, color: lead.statusColor }}>
                  {lead.statusName}
                </Badge>
                {lead.convertedAt && <Badge variant="outline">Конвертирован</Badge>}
                {lead.deletedAt && <Badge variant="destructive">В корзине</Badge>}
              </CardTitle>
              {lead.clientName && <p className="text-sm text-muted-foreground mt-0.5">{lead.clientName}</p>}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <InfoRow
              icon={<Phone className="h-4 w-4" />}
              label="Телефон"
              value={lead.phone ? <a className="hover:underline" href={`tel:${lead.phone.replace(/[^+\d]/g, '')}`}>{lead.phone}</a> : null}
            />
            <InfoRow
              icon={<Mail className="h-4 w-4" />}
              label="Email"
              value={lead.email ? <a className="hover:underline" href={`mailto:${lead.email}`}>{lead.email}</a> : null}
            />
            <InfoRow
              icon={<Building2 className="h-4 w-4" />}
              label="Компания"
              value={
                lead.companyName ? (
                  lead.companyId ? (
                    <button className="hover:underline text-primary" onClick={() => navigate(`/companies/${lead.companyId}`)}>
                      {lead.companyName}
                    </button>
                  ) : (
                    <span className="text-muted-foreground">{lead.companyName} (из заявки)</span>
                  )
                ) : null
              }
            />
            <InfoRow
              icon={<Tag className="h-4 w-4" />}
              label="Источник"
              value={lead.sourceName}
            />
            <InfoRow icon={<UserRound className="h-4 w-4" />} label="Ответственный" value={lead.responsibleName} />
            <InfoRow
              icon={null}
              label="Создан"
              value={format(new Date(lead.createdAt), 'd MMMM yyyy, HH:mm', { locale: ru })}
            />
          </div>
          {lead.comment && (
            <div className="mt-4">
              <div className="text-sm font-medium mb-1">Комментарий</div>
              <p className="text-sm text-muted-foreground whitespace-pre-wrap">{lead.comment}</p>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Связанные сделки</CardTitle>
          </CardHeader>
          <CardContent>
            {cardQuery.data.deals.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {lead.convertedAt
                  ? 'Сделки не найдены'
                  : 'Сделок пока нет — конвертируйте лид кнопкой «Создать сделку»'}
              </p>
            ) : (
              <ul className="space-y-2">
                {cardQuery.data.deals.map((deal) => (
                  <li key={deal.id}>
                    <button
                      className="flex w-full items-center gap-2 rounded-md border p-2 text-left text-sm hover:bg-accent/50"
                      onClick={() => navigate(`/deals/${deal.id}`)}
                    >
                      <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: deal.stageColor }} />
                      <span className="font-medium truncate">{deal.title}</span>
                      {deal.amount && <span className="text-xs text-muted-foreground ml-auto shrink-0">{Number(deal.amount).toLocaleString('ru-RU')} ₽</span>}
                      <span className="text-xs text-muted-foreground shrink-0">{deal.stageName}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <ActivityListBlock title="Дела и задачи" link={{ leadId: leadId }} />
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <MessageSquarePlus className="h-4 w-4" />
            Комментарии
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-2">
            {(commentsQuery.data?.items ?? []).map((comment) => (
              <div key={comment.id} className="rounded-md border p-2.5 text-sm">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{comment.authorName}</span>
                  <span className="text-xs text-muted-foreground">
                    {format(new Date(comment.createdAt), 'd MMM yyyy, HH:mm', { locale: ru })}
                  </span>
                  {comment.authorId === session?.user.id && (
                    <button
                      className="ml-auto text-xs text-destructive hover:underline"
                      onClick={() => deleteCommentMutation.mutate(comment.id)}
                    >
                      Удалить
                    </button>
                  )}
                </div>
                <p className="mt-1 whitespace-pre-wrap">{comment.body}</p>
              </div>
            ))}
            {commentsQuery.isLoading && <Skeleton className="h-12 w-full" />}
            {(commentsQuery.data?.items.length ?? 0) === 0 && !commentsQuery.isLoading && (
              <p className="text-sm text-muted-foreground">Комментариев пока нет</p>
            )}
          </div>
          <div className="flex gap-2">
            <Textarea
              rows={2}
              placeholder="Добавить комментарий…"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && commentText.trim()) {
                  addCommentMutation.mutate(commentText.trim())
                }
              }}
            />
            <Button
              size="icon"
              className="shrink-0 self-end"
              disabled={!commentText.trim() || addCommentMutation.isPending}
              aria-label="Отправить комментарий"
              onClick={() => addCommentMutation.mutate(commentText.trim())}
            >
              {addCommentMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </Button>
          </div>
        </CardContent>
      </Card>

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

      <LeadFormDialog open={editOpen} lead={lead} onOpenChange={setEditOpen} />
      <ConvertDialog open={convertOpen} lead={lead} onOpenChange={setConvertOpen} />

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить лид?</AlertDialogTitle>
            <AlertDialogDescription>
              Лид «{lead.title}» будет перемещён в корзину и исчезнет с доски. Его можно восстановить.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => deleteMutation.mutate(lead.id)}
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
