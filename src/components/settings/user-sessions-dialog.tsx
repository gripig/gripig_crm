'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { format } from 'date-fns'
import { ru } from 'date-fns/locale'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { api, ApiClientError } from '@/lib/api-client'
import type { UserRow } from '@/components/settings/users-view'

interface SessionInfo {
  id: string
  ip: string | null
  userAgent: string | null
  createdAt: string
  expiresAt: string
  isCurrent: boolean
}

export function UserSessionsDialog({
  user,
  onOpenChange,
}: {
  user: UserRow | null
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()

  const sessionsQuery = useQuery({
    queryKey: ['user-sessions', user?.id],
    queryFn: () => api<SessionInfo[]>(`/users/${user!.id}/sessions`),
    enabled: !!user,
  })

  const revokeMutation = useMutation({
    mutationFn: () => api<{ revoked: number }>(`/users/${user!.id}/sessions`, { method: 'DELETE' }),
    onSuccess: (result) => {
      toast.success(`Завершено сессий: ${result.revoked}`)
      queryClient.invalidateQueries({ queryKey: ['user-sessions', user?.id] })
    },
    onError: (err) => toast.error(err instanceof ApiClientError ? err.message : 'Не удалось завершить сессии'),
  })

  return (
    <Dialog open={!!user} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Активные сессии</DialogTitle>
          <DialogDescription>
            {user && [user.lastName, user.firstName].filter(Boolean).join(' ')} — устройства, с которых выполнен вход.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 max-h-80 overflow-y-auto">
          {sessionsQuery.isLoading && <p className="text-sm text-muted-foreground">Загрузка…</p>}
          {sessionsQuery.data?.length === 0 && (
            <p className="text-sm text-muted-foreground">Активных сессий нет.</p>
          )}
          {sessionsQuery.data?.map((session) => (
            <div key={session.id} className="rounded-md border p-3 text-sm space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-medium">
                  {session.userAgent ? session.userAgent.slice(0, 48) : 'Неизвестное устройство'}
                </span>
                {session.isCurrent && <Badge variant="secondary">Текущая</Badge>}
              </div>
              <div className="text-xs text-muted-foreground">
                IP: {session.ip ?? '—'} · вход: {format(new Date(session.createdAt), 'd MMM yyyy, HH:mm', { locale: ru })}
              </div>
            </div>
          ))}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Закрыть
          </Button>
          <Button
            variant="destructive"
            onClick={() => revokeMutation.mutate()}
            disabled={revokeMutation.isPending || (sessionsQuery.data?.length ?? 0) === 0}
            className="gap-2"
          >
            {revokeMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Завершить все сессии
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
