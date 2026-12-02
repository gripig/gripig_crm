'use client'

// Раздел «Интеграции» (ТЗ §14): API-ключи, правила распределения по источнику, логи, документация.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Copy, ExternalLink, KeyRound, Loader2, Plus, ScrollText, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
import type { ApiKeyDto, DistributionRuleDto, IntegrationLogDto } from '@/modules/integrations/service'

const MODE_LABELS: Record<string, string> = {
  ROUND_ROBIN: 'По очереди',
  FIXED_USER: 'На сотрудника',
  MANUAL: 'Вручную',
}

export function IntegrationsView() {
  const queryClient = useQueryClient()
  const [createOpen, setCreateOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [newLimit, setNewLimit] = useState('60')
  const [createdSecret, setCreatedSecret] = useState<string | null>(null)
  const [revokeTarget, setRevokeTarget] = useState<ApiKeyDto | null>(null)

  const [ruleSourceId, setRuleSourceId] = useState('')
  const [ruleMode, setRuleMode] = useState('ROUND_ROBIN')
  const [ruleUserId, setRuleUserId] = useState('')

  const keysQuery = useQuery({
    queryKey: ['api-keys'],
    queryFn: () => api<{ items: ApiKeyDto[] }>('/api-keys'),
  })
  const logsQuery = useQuery({
    queryKey: ['integration-logs'],
    queryFn: () => api<{ items: IntegrationLogDto[]; total: number }>('/integration-logs'),
  })
  const rulesQuery = useQuery({
    queryKey: ['distribution-rules'],
    queryFn: () => api<{ items: DistributionRuleDto[] }>('/settings/distribution'),
  })
  const sourcesQuery = useQuery({
    queryKey: ['lead-sources'],
    queryFn: () => api<{ items: { id: string; name: string }[] }>('/lead-sources'),
    staleTime: 5 * 60_000,
  })
  const usersQuery = useQuery({
    queryKey: ['user-options'],
    queryFn: () => api<{ items: { id: string; name: string }[] }>('/users/options'),
    staleTime: 5 * 60_000,
  })

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ['api-keys'] })
    queryClient.invalidateQueries({ queryKey: ['integration-logs'] })
    queryClient.invalidateQueries({ queryKey: ['distribution-rules'] })
    queryClient.invalidateQueries({ queryKey: ['audit'] })
  }

  const createMutation = useMutation({
    mutationFn: () =>
      api<{ key: ApiKeyDto; secret: string }>('/api-keys', {
        method: 'POST',
        body: { name: newName.trim(), rateLimitPerMin: Number(newLimit) || 60 },
      }),
    onSuccess: (result) => {
      setCreatedSecret(result.secret)
      setCreateOpen(false)
      setNewName('')
      setNewLimit('60')
      invalidate()
    },
    onError: (err) => toast.error(err instanceof ApiClientError ? err.message : 'Не удалось создать ключ'),
  })

  const revokeMutation = useMutation({
    mutationFn: (id: string) => api(`/api-keys/${id}/revoke`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Ключ отозван')
      setRevokeTarget(null)
      invalidate()
    },
    onError: (err) => toast.error(err instanceof ApiClientError ? err.message : 'Не удалось отозвать ключ'),
  })

  const saveRuleMutation = useMutation({
    mutationFn: () =>
      api('/settings/distribution', {
        method: 'POST',
        body: {
          sourceId: ruleSourceId,
          mode: ruleMode,
          fixedUserId: ruleMode === 'FIXED_USER' ? ruleUserId || null : null,
        },
      }),
    onSuccess: () => {
      toast.success('Правило сохранено')
      setRuleSourceId('')
      setRuleMode('ROUND_ROBIN')
      setRuleUserId('')
      invalidate()
    },
    onError: (err) => toast.error(err instanceof ApiClientError ? err.message : 'Не удалось сохранить правило'),
  })

  const deleteRuleMutation = useMutation({
    mutationFn: (id: string) => api('/settings/distribution', { method: 'DELETE', body: { id } }),
    onSuccess: () => {
      toast.success('Правило удалено')
      invalidate()
    },
    onError: (err) => toast.error(err instanceof ApiClientError ? err.message : 'Не удалось удалить правило'),
  })

  const keys = keysQuery.data?.items ?? []
  const rules = rulesQuery.data?.items ?? []
  const logs = logsQuery.data?.items ?? []

  return (
    <div className="space-y-4 max-w-5xl">
      {/* ─── API-ключи ─── */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center justify-between text-base">
            <span className="flex items-center gap-2">
              <KeyRound className="h-4 w-4" />
              API-ключи
            </span>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Создать ключ
            </Button>
          </CardTitle>
          <CardDescription>
            Ключ используется внешними сайтами для отправки лидов (Authorization: Bearer). Полный ключ показывается один раз.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {keysQuery.isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : keys.length === 0 ? (
            <p className="text-sm text-muted-foreground">Ключей пока нет. Создайте ключ и передайте его разработчикам сайта.</p>
          ) : (
            <div className="rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Название</TableHead>
                    <TableHead>Ключ</TableHead>
                    <TableHead className="hidden md:table-cell">Лимит</TableHead>
                    <TableHead className="hidden md:table-cell">Последний запрос</TableHead>
                    <TableHead>Статус</TableHead>
                    <TableHead className="w-12" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {keys.map((k) => (
                    <TableRow key={k.id}>
                      <TableCell className="font-medium">{k.name}</TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">{k.keyPrefix}…</TableCell>
                      <TableCell className="hidden md:table-cell text-sm">{k.rateLimitPerMin}/мин</TableCell>
                      <TableCell className="hidden md:table-cell text-sm text-muted-foreground">
                        {k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString('ru-RU') : '—'}
                      </TableCell>
                      <TableCell>
                        {k.revokedAt ? (
                          <Badge variant="outline" className="bg-gray-100 text-gray-600 border-transparent">Отозван</Badge>
                        ) : (
                          <Badge variant="outline" className="bg-emerald-100 text-emerald-800 border-transparent">Активен</Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        {!k.revokedAt && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-destructive hover:text-destructive"
                            aria-label="Отозвать"
                            onClick={() => setRevokeTarget(k)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ─── Правила распределения по источнику ─── */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Правила распределения по источнику</CardTitle>
          <CardDescription>
            Приоритет над общим режимом организации (настройка режима — в разделе «Организация»).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1.5">
              <Label>Источник</Label>
              <Select value={ruleSourceId} onValueChange={setRuleSourceId}>
                <SelectTrigger className="w-44">
                  <SelectValue placeholder="Выберите" />
                </SelectTrigger>
                <SelectContent>
                  {(sourcesQuery.data?.items ?? []).map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Режим</Label>
              <Select value={ruleMode} onValueChange={setRuleMode}>
                <SelectTrigger className="w-52">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ROUND_ROBIN">По очереди между сотрудниками</SelectItem>
                  <SelectItem value="FIXED_USER">На конкретного сотрудника</SelectItem>
                  <SelectItem value="MANUAL">Вручную (без ответственного)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {ruleMode === 'FIXED_USER' && (
              <div className="space-y-1.5">
                <Label>Сотрудник</Label>
                <Select value={ruleUserId} onValueChange={setRuleUserId}>
                  <SelectTrigger className="w-44">
                    <SelectValue placeholder="Выберите" />
                  </SelectTrigger>
                  <SelectContent>
                    {(usersQuery.data?.items ?? []).map((u) => (
                      <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <Button
              onClick={() => saveRuleMutation.mutate()}
              disabled={!ruleSourceId || saveRuleMutation.isPending || (ruleMode === 'FIXED_USER' && !ruleUserId)}
            >
              {saveRuleMutation.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
              Сохранить правило
            </Button>
          </div>

          {rules.length === 0 ? (
            <p className="text-sm text-muted-foreground">Правила по источникам не заданы — действует общий режим организации.</p>
          ) : (
            <div className="rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Источник</TableHead>
                    <TableHead>Режим</TableHead>
                    <TableHead>Сотрудник</TableHead>
                    <TableHead className="w-12" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rules.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-medium">{r.sourceName}</TableCell>
                      <TableCell>{MODE_LABELS[r.mode]}</TableCell>
                      <TableCell>{r.fixedUserName ?? '—'}</TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-destructive hover:text-destructive"
                          aria-label="Удалить правило"
                          onClick={() => deleteRuleMutation.mutate(r.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ─── Логи ─── */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ScrollText className="h-4 w-4" />
            Логи запросов
            {logsQuery.data && <Badge variant="secondary">{logsQuery.data.total}</Badge>}
          </CardTitle>
          <CardDescription>Последние 50 запросов к интеграционному эндпоинту.</CardDescription>
        </CardHeader>
        <CardContent>
          {logsQuery.isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : logs.length === 0 ? (
            <p className="text-sm text-muted-foreground">Запросов пока не было.</p>
          ) : (
            <div className="rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Время</TableHead>
                    <TableHead>Ключ</TableHead>
                    <TableHead>HTTP</TableHead>
                    <TableHead className="hidden md:table-cell">Данные</TableHead>
                    <TableHead className="hidden lg:table-cell">IP</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="text-sm whitespace-nowrap">{new Date(log.createdAt).toLocaleString('ru-RU')}</TableCell>
                      <TableCell className="text-sm">{log.apiKeyName ?? '—'}</TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={
                            log.statusCode < 400
                              ? 'bg-emerald-100 text-emerald-800 border-transparent'
                              : log.statusCode < 500
                                ? 'bg-amber-100 text-amber-800 border-transparent'
                                : 'bg-red-100 text-red-800 border-transparent'
                          }
                        >
                          {log.statusCode}
                        </Badge>
                        {log.errorCode && <div className="text-xs text-muted-foreground mt-0.5">{log.errorCode}</div>}
                      </TableCell>
                      <TableCell className="hidden md:table-cell text-sm text-muted-foreground max-w-72 truncate">
                        {log.payloadSummary ?? '—'}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell text-sm text-muted-foreground">{log.ip ?? '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ─── Документация API ─── */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center justify-between text-base">
            Документация API
            <Button
              variant="outline"
              size="sm"
              onClick={() => window.open('/api-docs', '_blank')}
            >
              <ExternalLink className="h-3.5 w-3.5 mr-1" />
              Swagger UI
            </Button>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Приём заявки с внешнего сайта:
          </p>
          <pre className="rounded-md bg-muted p-3 text-xs overflow-x-auto whitespace-pre-wrap">{`POST /api/v1/integrations/leads
Authorization: Bearer ck_<ключ>
Idempotency-Key: <необязательный уникальный ключ запроса>
Content-Type: application/json

{
  "name": "Иван",
  "phone": "+7 999 000-00-00",
  "email": "test@example.com",
  "company": "ООО Компания",
  "message": "Интересует коммерческое предложение",
  "source": "website"
}`}</pre>
          <div className="text-sm space-y-1 text-muted-foreground">
            <p>Ответ: <code className="font-mono">201 {'{ "leadId": "…", "duplicate": false, "status": "created" }'}</code></p>
            <p>Дубль по телефону/email в открытом статусе: <code className="font-mono">200 {'{ "duplicate": true }'}</code></p>
            <p>Ошибки: 400 (валидация), 401 (ключ), 413 (тело &gt; 16 КБ), 429 (лимит запросов)</p>
            <p>Рекомендация: используйте captcha на стороне сайта для защиты от спама.</p>
          </div>
        </CardContent>
      </Card>

      {/* Диалог создания ключа */}
      <Dialog open={createOpen} onOpenChange={(open) => { setCreateOpen(open); if (!open) setNewName('') }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Новый API-ключ</DialogTitle>
            <DialogDescription>
              Задайте название и лимит запросов в минуту. Полный ключ будет показан один раз.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="api-key-name">Название *</Label>
              <Input
                id="api-key-name"
                placeholder="Сайт корпоративный"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="api-key-limit">Лимит запросов в минуту</Label>
              <Input id="api-key-limit" type="number" min={1} max={600} value={newLimit} onChange={(e) => setNewLimit(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>Отмена</Button>
            <Button onClick={() => createMutation.mutate()} disabled={!newName.trim() || createMutation.isPending}>
              {createMutation.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
              Создать
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Диалог одноразового показа ключа */}
      <Dialog open={!!createdSecret} onOpenChange={(open) => !open && setCreatedSecret(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Ключ создан</DialogTitle>
            <DialogDescription>
              Скопируйте ключ сейчас — после закрытия окна он больше не будет доступен.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2">
            <code className="flex-1 rounded-md bg-muted p-3 text-sm font-mono break-all">{createdSecret}</code>
            <Button
              variant="outline"
              size="icon"
              aria-label="Копировать"
              onClick={() => {
                if (createdSecret) {
                  void navigator.clipboard.writeText(createdSecret)
                  toast.success('Ключ скопирован')
                }
              }}
            >
              <Copy className="h-4 w-4" />
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setCreatedSecret(null)}>Готово</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Диалог отзыва */}
      <AlertDialog open={!!revokeTarget} onOpenChange={(open) => !open && setRevokeTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Отозвать ключ «{revokeTarget?.name}»?</AlertDialogTitle>
            <AlertDialogDescription>
              Сайты, использующие этот ключ, перестанут отправлять заявки. Отзыв необратим — потребуется новый ключ.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => revokeTarget && revokeMutation.mutate(revokeTarget.id)}
            >
              Отозвать
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
