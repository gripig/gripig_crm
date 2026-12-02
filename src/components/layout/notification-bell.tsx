'use client'

// Колокольчик уведомлений (ТЗ §12): опрос раз в 60 с, отметка прочитанных.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, CheckCheck, Circle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { api } from '@/lib/api-client'
import { useHashRoute } from '@/hooks/use-hash-route'
import type { NotificationDto } from '@/modules/notifications/service'

const POLL_MS = 60_000

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return 'только что'
  if (minutes < 60) return `${minutes} мин назад`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} ч назад`
  const days = Math.floor(hours / 24)
  return days === 1 ? 'вчера' : `${days} дн назад`
}

export function NotificationBell() {
  const queryClient = useQueryClient()
  const { navigate } = useHashRoute()
  const [open, setOpen] = useState(false)

  const notificationsQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<{ items: NotificationDto[]; unreadCount: number }>('/notifications'),
    refetchInterval: POLL_MS,
    staleTime: 30_000,
  })

  const markRead = useMutation({
    mutationFn: async (id: string) => api(`/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
    },
  })

  const markAll = useMutation({
    mutationFn: async () => api('/notifications/read-all', { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
    },
  })

  const unread = notificationsQuery.data?.unreadCount ?? 0
  const items = notificationsQuery.data?.items ?? []

  function openNotification(n: NotificationDto) {
    if (!n.readAt) markRead.mutate(n.id)
    if (n.type === 'activity_reminder') navigate('/calendar')
    setOpen(false)
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label="Уведомления">
          <Bell className="h-5 w-5" />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-0.5 rounded-full bg-destructive text-[10px] leading-4 text-white text-center font-medium">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 max-h-96 overflow-y-auto">
        <div className="flex items-center justify-between px-2 py-1.5">
          <span className="text-sm font-medium">Уведомления</span>
          {unread > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              onClick={() => markAll.mutate()}
              disabled={markAll.isPending}
            >
              <CheckCheck className="h-3.5 w-3.5 mr-1" />
              Прочитать все
            </Button>
          )}
        </div>
        <DropdownMenuSeparator />
        {items.length === 0 ? (
          <div className="px-3 py-6 text-center text-sm text-muted-foreground">Уведомлений нет</div>
        ) : (
          items.map((n) => (
            <DropdownMenuItem
              key={n.id}
              className={`flex-col items-start gap-0.5 px-3 py-2 cursor-pointer ${n.readAt ? '' : 'bg-accent/40'}`}
              onClick={() => openNotification(n)}
            >
              <div className="flex items-center gap-1.5 w-full">
                {!n.readAt && <Circle className="h-2 w-2 fill-primary text-primary shrink-0" />}
                <span className="text-sm font-medium leading-tight flex-1">{n.title}</span>
              </div>
              {n.body && <div className="text-xs text-muted-foreground">{n.body}</div>}
              <div className="text-[11px] text-muted-foreground">{timeAgo(n.createdAt)}</div>
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
