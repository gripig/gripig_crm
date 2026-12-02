'use client'

// Мастер пакетного импорта контактов (ТЗ §6):
// файл → сопоставление столбцов с предпросмотром → стратегия дублей → результат и отчёт.

import { useMemo, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  Loader2,
  SkipForward,
  Upload,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Progress } from '@/components/ui/progress'
import { api, ApiClientError } from '@/lib/api-client'

const IMPORT_FIELDS: { key: FieldKey; label: string; required?: boolean }[] = [
  { key: 'firstName', label: 'Имя', required: true },
  { key: 'lastName', label: 'Фамилия' },
  { key: 'middleName', label: 'Отчество' },
  { key: 'phone', label: 'Телефон' },
  { key: 'email', label: 'Email' },
  { key: 'companyName', label: 'Компания (название)' },
  { key: 'position', label: 'Должность' },
  { key: 'comment', label: 'Комментарий' },
]

type FieldKey = 'firstName' | 'lastName' | 'middleName' | 'phone' | 'email' | 'companyName' | 'position' | 'comment'

const STRATEGIES = [
  { value: 'SKIP', label: 'Пропускать дубликаты', hint: 'Новые контакты создаются, строки с существующим телефоном или email пропускаются' },
  { value: 'UPDATE', label: 'Обновлять существующие', hint: 'Найденные по телефону/email контакты обновляются из файла, новых записей не создаётся' },
  { value: 'UPSERT', label: 'Обновлять и добавлять', hint: 'Найденные контакты обновляются, остальные создаются. Рекомендуется для первой загрузки' },
] as const

interface AnalyzeResponse {
  columns: string[]
  totalRows: number
  mapping: Partial<Record<FieldKey, number>>
  rawRows: string[][]
  preview: {
    rowNumber: number
    values: Record<string, string>
    issues: string[]
    duplicates: { id: string; name: string; matchedBy: string }[]
  }[]
  fileName: string
}

interface ExecuteResult {
  importId: string
  stats: { total: number; created: number; updated: number; skipped: number; errors: number }
  errors: { rowNumber: number; message: string; values: string }[]
}

interface WizardStep {
  file: File
  analyze?: AnalyzeResponse
  mapping: Record<string, number>
  strategy: 'SKIP' | 'UPDATE' | 'UPSERT'
}

export function ImportWizardDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState(1)
  const [file, setFile] = useState<File | null>(null)
  const [analyze, setAnalyze] = useState<AnalyzeResponse | null>(null)
  const [mapping, setMapping] = useState<Record<string, number>>({})
  const [strategy, setStrategy] = useState<'SKIP' | 'UPDATE' | 'UPSERT'>('UPSERT')
  const [result, setResult] = useState<ExecuteResult | null>(null)

  const analyzeMutation = useMutation({
    mutationFn: async (picked: File) => {
      const form = new FormData()
      form.append('file', picked)
      return api<AnalyzeResponse>('/contacts/import/analyze', { method: 'POST', body: form, rawBody: true })
    },
    onSuccess: (data) => {
      setAnalyze(data)
      // Нормализация маппинга: отсутствующие поля -> -1 (не импортировать)
      const normalized: Record<string, number> = {}
      for (const field of IMPORT_FIELDS) {
        normalized[field.key] = data.mapping[field.key] ?? -1
      }
      setMapping(normalized)
      setStep(2)
    },
    onError: (error) => {
      toast.error(error instanceof ApiClientError ? error.message : 'Не удалось разобрать файл')
    },
  })

  const executeMutation = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error('Файл не выбран')
      // Несопоставленные поля (-1) не передаются на сервер
      const serverMapping: Record<string, number> = {}
      for (const [key, index] of Object.entries(mapping)) {
        if (index >= 0) serverMapping[key] = index
      }
      const form = new FormData()
      form.append('file', file)
      form.append('mapping', JSON.stringify(serverMapping))
      form.append('strategy', strategy)
      return api<ExecuteResult>('/contacts/import/execute', { method: 'POST', body: form, rawBody: true })
    },
    onSuccess: (data) => {
      setResult(data)
      setStep(4)
      toast.success('Импорт завершён')
    },
    onError: (error) => {
      toast.error(error instanceof ApiClientError ? error.message : 'Ошибка импорта')
    },
  })

  // Сброс при закрытии — состояние готово к следующему открытию без эффекта
  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setStep(1)
      setFile(null)
      setAnalyze(null)
      setMapping({})
      setStrategy('UPSERT')
      setResult(null)
      analyzeMutation.reset()
      executeMutation.reset()
    }
    onOpenChange(nextOpen)
  }

  // Локальный предпросмотр: пересчёт при смене маппинга
  const previewRows = useMemo(() => {
    if (!analyze) return []
    const serverByRow = new Map(analyze.preview.map((p) => [p.rowNumber, p]))
    return analyze.rawRows.slice(0, 20).map((row, index) => {
      const server = serverByRow.get(index + 1)
      const values: Record<string, string> = {}
      for (const field of IMPORT_FIELDS) {
        const colIndex = mapping[field.key]
        values[field.key] = colIndex >= 0 ? (row[colIndex] ?? '').trim() : ''
      }
      return { rowNumber: index + 1, values, issues: server?.issues ?? [], duplicates: server?.duplicates ?? [] }
    })
  }, [analyze, mapping])

  const mappedCount = Object.values(mapping).filter((v) => v >= 0).length
  const missingRequired = !mapping.firstName || mapping.firstName < 0

  function onPickFile(picked: File | undefined) {
    setResult(null)
    setAnalyze(null)
    setFile(picked ?? null)
  }

  function close() {
    handleOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5" />
            Импорт контактов из Excel или CSV
          </DialogTitle>
          <DialogDescription>
            Шаг {Math.min(step, 4)} из 4 — {['загрузка файла', 'сопоставление столбцов', 'правила дублей', 'результат'][step - 1]}
          </DialogDescription>
        </DialogHeader>

        {step === 1 && (
          <div className="space-y-4">
            <div
              className="rounded-lg border-2 border-dashed p-8 text-center cursor-pointer hover:bg-accent/40 transition-colors"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                onPickFile(e.dataTransfer.files?.[0])
              }}
            >
              <Upload className="h-8 w-8 mx-auto text-muted-foreground" />
              <p className="mt-2 text-sm font-medium">
                {file ? file.name : 'Нажмите или перетащите файл сюда'}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                Excel (.xlsx, .xls) или CSV. До 10 МБ и 10 000 строк. Первая строка файла должна содержать заголовки столбцов.
              </p>
              <Input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.txt"
                className="hidden"
                onChange={(e) => onPickFile(e.target.files?.[0])}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              CRM проанализирует структуру файла, предложит сопоставление столбцов с полями контакта и покажет
              предпросмотр с проверкой данных и найденными дубликатами перед выполнением импорта.
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={close}>Отмена</Button>
              <Button disabled={!file || analyzeMutation.isPending} onClick={() => file && analyzeMutation.mutate(file)}>
                {analyzeMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Анализировать файл
              </Button>
            </DialogFooter>
          </div>
        )}

        {step === 2 && analyze && (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Файл «{analyze.fileName}»: {analyze.totalRows} строк данных, {analyze.columns.length} столбцов.
              Укажите, какой столбец файла соответствует каждому полю CRM.
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {IMPORT_FIELDS.map((field) => (
                <div key={field.key} className="space-y-1.5">
                  <Label className="text-xs">
                    {field.label}
                    {field.required && <span className="text-destructive"> *</span>}
                  </Label>
                  <Select
                    value={String(mapping[field.key] ?? -1)}
                    onValueChange={(value) => setMapping((prev) => ({ ...prev, [field.key]: Number(value) }))}
                  >
                    <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="-1">— Не импортировать —</SelectItem>
                      {analyze.columns.map((col, index) => (
                        <SelectItem key={index} value={String(index)}>{col}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>

            <div className="rounded-lg border overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="p-2 text-left font-medium text-muted-foreground">#</th>
                    {IMPORT_FIELDS.map((f) => (
                      <th key={f.key} className="p-2 text-left font-medium text-muted-foreground whitespace-nowrap">
                        {f.label}
                      </th>
                    ))}
                    <th className="p-2 text-left font-medium text-muted-foreground">Проверка</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {previewRows.map((row) => (
                    <tr key={row.rowNumber} className={row.issues.length ? 'bg-destructive/5' : ''}>
                      <td className="p-2 text-muted-foreground">{row.rowNumber}</td>
                      {IMPORT_FIELDS.map((f) => (
                        <td key={f.key} className="p-2 max-w-32 truncate" title={row.values[f.key]}>
                          {row.values[f.key] || <span className="text-muted-foreground/50">—</span>}
                        </td>
                      ))}
                      <td className="p-2">
                        {row.issues.length ? (
                          <span className="text-destructive flex items-center gap-1 whitespace-nowrap">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            {row.issues.join(', ')}
                          </span>
                        ) : row.duplicates.length ? (
                          <span className="text-amber-600 flex items-center gap-1 whitespace-nowrap">
                            <Copy className="h-3 w-3 shrink-0" />
                            Дубликат: {row.duplicates[0].name} ({row.duplicates[0].matchedBy})
                          </span>
                        ) : (
                          <span className="text-emerald-600 flex items-center gap-1 whitespace-nowrap">
                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                            ОК
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground">
              Показаны первые {Math.min(20, analyze.totalRows)} строк из {analyze.totalRows}. Компании из столбца
              «Компания» сопоставляются с существующими по названию; при отсутствии компания создаётся.
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => setStep(1)}>Назад</Button>
              <Button
                disabled={missingRequired}
                onClick={() => setStep(3)}
                title={missingRequired ? 'Сопоставьте столбец с полем «Имя»' : undefined}
              >
                Далее
              </Button>
            </DialogFooter>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Сопоставлено полей: {mappedCount} из {IMPORT_FIELDS.length}. Выберите, как поступать с дубликатами.
            </p>
            <RadioGroup value={strategy} onValueChange={(v) => setStrategy(v as typeof strategy)} className="space-y-3">
              {STRATEGIES.map((s) => (
                <Label
                  key={s.value}
                  htmlFor={`strategy-${s.value}`}
                  className={`flex items-start gap-3 rounded-lg border p-4 cursor-pointer ${
                    strategy === s.value ? 'border-primary bg-accent/50' : ''
                  }`}
                >
                  <RadioGroupItem value={s.value} id={`strategy-${s.value}`} className="mt-1" />
                  <div>
                    <div className="font-medium text-sm">{s.label}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">{s.hint}</div>
                  </div>
                </Label>
              ))}
            </RadioGroup>
            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <SkipForward className="h-3 w-3" />
              Импорт выполняется построчно: ошибка одной строки не прерывает остальные и попадает в отчёт.
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => setStep(2)}>Назад</Button>
              <Button disabled={executeMutation.isPending} onClick={() => executeMutation.mutate()}>
                {executeMutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Импорт выполняется…
                  </>
                ) : (
                  'Запустить импорт'
                )}
              </Button>
            </DialogFooter>
          </div>
        )}

        {step === 4 && result && (
          <div className="space-y-4">
            <Progress value={100} className="h-1" />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {[
                { label: 'Строк в файле', value: result.stats.total, tone: 'default' as const },
                { label: 'Создано', value: result.stats.created, tone: 'success' as const },
                { label: 'Обновлено', value: result.stats.updated, tone: 'success' as const },
                { label: 'Пропущено', value: result.stats.skipped, tone: 'warn' as const },
                { label: 'Ошибок', value: result.stats.errors, tone: 'danger' as const },
              ].map((item) => (
                <div key={item.label} className="rounded-lg border p-3 text-center">
                  <div className={`text-2xl font-semibold ${
                    item.tone === 'success' ? 'text-emerald-600' : item.tone === 'warn' ? 'text-amber-600' : item.tone === 'danger' ? 'text-destructive' : ''
                  }`}>
                    {item.value}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">{item.label}</div>
                </div>
              ))}
            </div>

            {result.errors.length > 0 && (
              <div className="rounded-lg border">
                <div className="border-b bg-muted/50 px-3 py-2 text-sm font-medium">
                  Строки с ошибками ({result.errors.length})
                </div>
                <div className="max-h-48 overflow-y-auto divide-y">
                  {result.errors.slice(0, 100).map((e) => (
                    <div key={e.rowNumber} className="flex items-start gap-3 px-3 py-2 text-sm">
                      <Badge variant="outline" className="shrink-0">Стр. {e.rowNumber}</Badge>
                      <span className="text-muted-foreground truncate" title={e.values}>{e.values}</span>
                      <span className="text-destructive ml-auto text-right">{e.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <DialogFooter>
              {result.importId && (
                <Button variant="outline" asChild>
                  <a href={`/api/v1/contacts/import/${result.importId}?download=1`} download>
                    <Download className="h-4 w-4 mr-2" />
                    Скачать отчёт (Excel)
                  </a>
                </Button>
              )}
              <Button onClick={close}>Готово</Button>
            </DialogFooter>
          </div>
        )}

        {step === 2 && !analyze && (
          <div className="space-y-3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
