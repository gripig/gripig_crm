'use client'

import { useState } from 'react'
import { Copy, Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

/** Показ временного пароля один раз (ТЗ §19: секреты в интерфейсе не хранятся). */
export function GeneratedPasswordDialog({
  data,
  onOpenChange,
}: {
  data: { password: string; email: string } | null
  onOpenChange: (open: boolean) => void
}) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    if (!data) return
    try {
      await navigator.clipboard.writeText(data.password)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // clipboard недоступен — пользователь скопирует вручную
    }
  }

  return (
    <Dialog open={!!data} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Временный пароль создан</DialogTitle>
          <DialogDescription>
            {data && <>Пароль для <b>{data.email}</b>. Он показывается только один раз — передайте его сотруднику сейчас.</>}
          </DialogDescription>
        </DialogHeader>
        <div className="rounded-md border bg-muted/40 px-4 py-3 font-mono text-lg text-center select-all">
          {data?.password}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={copy} className="gap-2">
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? 'Скопировано' : 'Копировать'}
          </Button>
          <Button onClick={() => onOpenChange(false)}>Готово</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
