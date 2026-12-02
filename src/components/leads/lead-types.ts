// Общие типы раздела «Лиды» (используются доской, карточкой и формами).

export interface LeadRow {
  id: string
  title: string
  clientName: string | null
  phone: string | null
  email: string | null
  companyName: string | null
  companyId: string | null
  contactId: string | null
  comment: string | null
  sourceId: string | null
  sourceName: string | null
  statusId: string
  statusName: string
  statusColor: string
  statusKind: string
  responsibleId: string
  responsibleName: string
  convertedAt: string | null
  deletedAt: string | null
  createdAt: string
  updatedAt: string
  nextActivity?: { id: string; title: string; startAt: string } | null
}

export interface LeadStatusRow {
  id: string
  name: string
  color: string
  kind: 'OPEN' | 'LOST' | 'CONVERTED'
  isInitial: boolean
  sortOrder: number
  leadsCount: number
}

// Канбан-колонка доски лидов
export interface KanbanColumn {
  id: string
  name: string
  color: string
  kind: string
  sortOrder: number
  total: number
  cards: LeadRow[]
}
