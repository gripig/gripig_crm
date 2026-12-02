'use client'

// Карточка сделки (ТЗ §9): информация, комментарии, дела, история этапов, закрытие.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { format } from 'date-fns'
import { ru } from 'date-fns/locale'
import {
  ArrowLeft,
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
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Undo2,
  UserRound,
  Workflow,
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
import { DealFormDialog } from '@/components/deals/deal-form-dialog'
import { ActivityListBlock } from '@/components/activities/activity-list-block'
import { CloseDealDialog } from '@/components/deals/close-dialog'
import type { DealRow } from '@/components/deals/deal-types'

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
}

interface StageHistoryItem {
  id: string
  action: string
  oldValue: string | null
  newValue: string | null
  actorName: string
  createdAt: string
}

const FIELD_LABELS: Record<string, string> = {
  title: 'Название',
  amount: 'Сумма',
  contactId: 'Контакт',
  companyId: 'Компания',
  comment: 'Комментарий',
  sourceId: 'Источник',
  responsibleId: 'Ответственный',
  expectedCloseDate: 'Дата закрытия',
  'массовое изменение': 'массовое изменение',
}

const ACTION_LABELS: Record<string, string> = {
  created: 'Создана',
  updated: 'Изменена',
  deleted: 'Удалена',
  restored: 'Восстановлена',
  stage_changed: 'Смена этапа',
  responsible_changed: 'Смена ответственного',
  deal_closed: 'Закрыта',
}

function formatMoney(value: string | null, currency: string): string {
  if (!value) return ''
  const num = Number(value)
  if (!Number.isFinite(num)) return ''
  return `${num.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ${currency === 'RUB' ? '₽' : currency}`
}

export function DealCardView({ dealId }: { dealId: string }) {
  const hasPerm = useHasPerm()
  const { data: session } = useSession()
  const { navigate } = useHashRoute()
  const queryClient = useQueryClient()
  const canUpdate = hasPerm('deals', 'update')
  const canDelete = hasPerm('deals', 'delete')

  const [editOpen, setEditOpen] = useState(false)
  const [closeOpen, setCloseOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [commentText, setCommentText] = useState('')

  const cardQuery = useQuery({
    queryKey: ['deal', dealId],
    queryFn: () =>
      api<{
        deal: DealRow
        activities: { id: string; title: string; typeName: string; startAt: string; status: string; responsibleName: string }[]
        stageHistory: StageHistoryItem[]
      }>(`/deals/${dealId}`),
    retry: false,
  })

  const historyQuery = useQuery({
    queryKey: ['history', 'DEAL', dealId],
    queryFn: () => api<{ items: HistoryEntry[] }>('/history', { query: { entityType: 'DEAL', entityId: dealId, pageSize: 20 } }),
    enabled: !!cardQuery.data,
  })

  const commentsQuery = useQuery({
    queryKey: ['comments', 'DEAL', dealId],
    queryFn: () => api<{ items: CommentItem[] }>('/comments', { query: { entityType: 'DEAL', entityId: dealId } }),
    enabled: !!cardQuery.data,
  })

  const addCommentMutation = useMutation({
    mutationFn: (text: string) =>
      api('/comments', { method: 'POST', body: { entityType: 'DEAL', entityId: dealId, body: text } }),
    onSuccess: () => {
      setCommentText('')
      queryClient.invalidateQueries({ queryKey: ['comments', 'DEAL', dealId] })
      queryClient.invalidateQueries({ queryKey: ['history'] })
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось добавить комментарий'),
  })

  const deleteCommentMutation = useMutation({
    mutationFn: (id: string) => api(`/comments/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['comments', 'DEAL', dealId] }),
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось удалить комментарий'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api(`/deals/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Сделка перемещена в корзину')
      queryClient.invalidateQueries({ queryKey: ['deals-kanban'] })
      setDeleteOpen(false)
      navigate('/deals')
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось удалить сделку'),
  })

  const restoreMutation = useMutation({
    mutationFn: (id: string) => api(`/deals/${id}/restore`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Сделка восстановлена')
      queryClient.invalidateQueries({ queryKey: ['deal', dealId] })
      queryClient.invalidateQueries({ queryKey: ['deals-kanban'] })
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось восстановить сделку'),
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
        <p className="text-lg font-medium">Сделка не найдена</p>
        <p className="mt-1 text-sm text-muted-foreground">Возможно, она удалена или недоступна по правам.</p>
        <Button variant="outline" className="mt-4" onClick={() => navigate('/deals')}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          К доске сделок
        </Button>
      </div>
    )
  }

  const deal = cardQuery.data.deal

  return (
    <div className="max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => navigate('/deals')}>
          <ArrowLeft className="h-4 w-4 mr-1" />
          Сделки
        </Button>
        <div className="ml-auto flex gap-2">
          {canUpdate && !deal.closedAt && !deal.deletedAt && (
            <>
              <Button
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-600/90"
                onClick={() => setCloseOpen(true)}
              >
                <ThumbsUp className="h-4 w-4 mr-1" />
                Успешно
              </Button>
              <Button size="sm" variant="outline" className="text-red-600 hover:text-red-600" onClick={() => setCloseOpen(true)}>
                <ThumbsDown className="h-4 w-4 mr-1" />
                Закрыть с проигрышем
              </Button>
              <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                <Pencil className="h-4 w-4 mr-1" />
                Редактировать
              </Button>
            </>
          )}
          {canDelete && !deal.deletedAt && (
            <Button variant="outline" size="sm" className="text-destructive" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="h-4 w-4 mr-1" />
              Удалить
            </Button>
          )}
          {canDelete && !!deal.deletedAt && (
            <Button
              variant="outline"
              size="sm"
              disabled={restoreMutation.isPending}
              onClick={() => restoreMutation.mutate(deal.id)}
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
              <Workflow className="h-6 w-6 text-primary" />
            </div>
            <div>
              <CardTitle className="flex flex-wrap items-center gap-2 text-xl">
                {deal.title}
                {deal.stageKind !== 'OPEN' && deal.closeResult ? null : (
                  <Badge className="border-transparent" style={{ backgroundColor: `${deal.stageColor}22`, color: deal.stageColor }}>
                    {deal.stageName}
                  </Badge>
                )}
                {deal.closeResult === 'WON' && <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">Успешно</Badge>}
                {deal.closeResult === 'LOST' && <Badge variant="destructive">Проиграна</Badge>}
                {deal.deletedAt && <Badge variant="destructive">В корзине</Badge>}
              </CardTitle>
              <p className="text-sm text-muted-foreground mt-0.5">
                {deal.pipelineName}
                {deal.amount && ` · ${formatMoney(deal.amount, deal.currency)}`}
              </p>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <InfoRow
              icon={<UserRound className="h-4 w-4" />}
              label="Контакт"
              value={
                deal.contactId ? (
                  <button className="hover:underline text-primary" onClick={() => navigate(`/contacts/${deal.contactId}`)}>
                    {deal.contactName}
                  </button>
                ) : null
              }
            />
            <InfoRow
              icon={<Building2 className="h-4 w-4" />}
              label="Компания"
              value={
                deal.companyId ? (
                  <button className="hover:underline text-primary" onClick={() => navigate(`/companies/${deal.companyId}`)}>
                    {deal.companyName}
                  </button>
                ) : null
              }
            />
            {deal.contactId && deal.contactName && (
              <>
                <ContactLinks contactId={deal.contactId} />
              </>
            )}
            <InfoRow
              icon={<CalendarClock className="h-4 w-4" />}
              label="Планируемое закрытие"
              value={deal.expectedCloseDate ? new Date(deal.expectedCloseDate).toLocaleDateString('ru-RU') : null}
            />
            <InfoRow
              icon={<Tag className="h-4 w-4" />}
              label="Источник"
              value={deal.sourceName}
            />
            <InfoRow icon={<UserRound className="h-4 w-4" />} label="Ответственный" value={deal.responsibleName} />
            <InfoRow
              icon={null}
              label="Создана"
              value={format(new Date(deal.createdAt), 'd MMMM yyyy, HH:mm', { locale: ru })}
            />
            {deal.closedAt && (
              <InfoRow
                icon={null}
                label="Закрыта"
                value={format(new Date(deal.closedAt), 'd MMMM yyyy, HH:mm', { locale: ru })}
              />
            )}
            {deal.lossReasonName && (
              <InfoRow icon={null} label="Причина проигрыша" value={deal.lossReasonName} />
            )}
          </div>
          {deal.comment && (
            <div className="mt-4">
              <div className="text-sm font-medium mb-1">Комментарий</div>
              <p className="text-sm text-muted-foreground whitespace-pre-wrap">{deal.comment}</p>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <ActivityListBlock title="Дела и задачи" link={{ dealId: dealId }} />

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <History className="h-4 w-4" />
              История этапов
            </CardTitle>
          </CardHeader>
          <CardContent>
            {cardQuery.data.stageHistory.length === 0 ? (
              <p className="text-sm text-muted-foreground">Этапы пока не менялись</p>
            ) : (
              <ol className="space-y-2">
                {cardQuery.data.stageHistory.map((entry) => (
                  <li key={entry.id} className="flex flex-wrap items-baseline gap-x-2 text-sm">
                    <span className="text-muted-foreground w-32 shrink-0">
                      {format(new Date(entry.createdAt), 'd MMM, HH:mm', { locale: ru })}
                    </span>
                    <span>
                      {entry.action === 'deal_closed' ? 'Закрыта' : `${entry.oldValue ?? '—'} → ${entry.newValue ?? '—'}`}
                    </span>
                    <span className="text-xs text-muted-foreground ml-auto">{entry.actorName}</span>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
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
              placeholder="Добавить комментарий… (Ctrl+Enter — отправить)"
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
            Полная история изменений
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

      <DealFormDialog open={editOpen} deal={deal} onOpenChange={setEditOpen} />
      <CloseDealDialog open={closeOpen} deal={deal} onOpenChange={setCloseOpen} />

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить сделку?</AlertDialogTitle>
            <AlertDialogDescription>
              Сделка «{deal.title}» будет перемещена в корзину. Её можно восстановить.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => deleteMutation.mutate(deal.id)}
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// Телефон и email контакта для быстрого связывания
function ContactLinks({ contactId }: { contactId: string }) {
  const query = useQuery({
    queryKey: ['contact', contactId],
    queryFn: () => api<{ contact: { phone: string | null; email: string | null } }>(`/contacts/${contactId}`),
    staleTime: 60_000,
  })
  if (!query.data) return null
  return (
    <>
      <InfoRow
        icon={<Phone className="h-4 w-4" />}
        label="Телефон контакта"
        value={query.data.contact.phone ? <a className="hover:underline" href={`tel:${query.data.contact.phone.replace(/[^+\d]/g, '')}`}>{query.data.contact.phone}</a> : null}
      />
      <InfoRow
        icon={<Mail className="h-4 w-4" />}
        label="Email контакта"
        value={query.data.contact.email ? <a className="hover:underline" href={`mailto:${query.data.contact.email}`}>{query.data.contact.email}</a> : null}
      />
    </>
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
