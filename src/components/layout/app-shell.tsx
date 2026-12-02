'use client'

import { useState } from 'react'
import {
  Building2,
  CalendarDays,
  Plug,
  ScrollText,
  ChevronDown,
  CircleUser,
  Contact,
  Home,
  KeyRound,
  ListTodo,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Users,
  Network,
  Briefcase,
  Target,
  Workflow,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useSession, useHasPerm } from '@/hooks/use-session'
import { useHashRoute } from '@/hooks/use-hash-route'
import { api } from '@/lib/api-client'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { NotificationBell } from '@/components/layout/notification-bell'

export function AppShell({ children, title }: { children: React.ReactNode; title: string }) {
  const { data } = useSession()
  const hasPerm = useHasPerm()
  const { navigate } = useHashRoute()
  const [menuOpen, setMenuOpen] = useState(false)
  const queryClient = useQueryClient()

  const user = data!.user
  const canLeads = hasPerm('leads', 'view')
  const canDeals = hasPerm('deals', 'view')
  const canContacts = hasPerm('contacts', 'view')
  const canCompanies = hasPerm('companies', 'view')
  const canUsers = hasPerm('users', 'view')
  const canSettings = hasPerm('settings', 'view')
  const canActivities = hasPerm('activities', 'view') || hasPerm('calendar', 'view')
  const canCalendar = hasPerm('calendar', 'view')
  const showSettings = canUsers || canSettings

  async function logout() {
    try {
      await api('/auth/logout', { method: 'POST' })
    } catch {
      // даже при ошибке сессия может быть недействительна
    }
    queryClient.removeQueries({ queryKey: ['me'] })
    navigate('/')
    window.location.hash = ''
    location.reload()
  }

  const navItem = (to: string, label: string, icon: React.ReactNode, active: boolean) => (
    <button
      key={to}
      onClick={() => {
        navigate(to)
        setMenuOpen(false)
      }}
      className={`flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors ${
        active ? 'bg-accent text-accent-foreground font-medium' : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground'
      }`}
    >
      {icon}
      {label}
    </button>
  )

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="flex h-14 items-center gap-3 px-4">
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setMenuOpen(!menuOpen)} aria-label="Меню">
            <Menu className="h-5 w-5" />
          </Button>
          <div className="font-semibold text-base">{title}</div>
          <div className="ml-auto flex items-center gap-2">
            <Badge variant="secondary" className="hidden sm:inline-flex">{data!.organization.name}</Badge>
            <NotificationBell />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="gap-2 px-2">
                  <CircleUser className="h-5 w-5" />
                  <span className="hidden sm:inline text-sm max-w-40 truncate">
                    {[user.lastName, user.firstName].filter(Boolean).join(' ') || user.email}
                  </span>
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>
                  <div className="text-sm font-medium">{[user.lastName, user.firstName].filter(Boolean).join(' ')}</div>
                  <div className="text-xs text-muted-foreground font-normal">{user.email}</div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigate('/change-password')}>
                  <KeyRound className="h-4 w-4 mr-2" />
                  Сменить пароль
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={logout} className="text-destructive focus:text-destructive">
                  <LogOut className="h-4 w-4 mr-2" />
                  Выйти
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      <div className="flex flex-1">
        {/* Сайдбар — десктоп */}
        <aside className="hidden md:flex w-60 shrink-0 flex-col border-r p-3 gap-1">
          <div className="px-3 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide">CRM</div>
          {navItem('/', 'Рабочий стол', <Home className="h-4 w-4" />, title === 'Рабочий стол')}
          {canLeads && navItem('/leads', 'Лиды', <Target className="h-4 w-4" />, title === 'Лиды' || title === 'Карточка лида' || title === 'Статусы лидов')}
          {canDeals && navItem('/deals', 'Сделки', <Workflow className="h-4 w-4" />, title === 'Сделки' || title === 'Карточка сделки' || title === 'Воронки и причины отказа')}
          {canActivities && navItem('/activities', 'Дела', <ListTodo className="h-4 w-4" />, title === 'Дела')}
          {canCalendar && navItem('/calendar', 'Календарь', <CalendarDays className="h-4 w-4" />, title === 'Календарь')}
          {canContacts && navItem('/contacts', 'Контакты', <Contact className="h-4 w-4" />, title === 'Контакты' || title === 'Карточка контакта')}
          {canCompanies && navItem('/companies', 'Компании', <Briefcase className="h-4 w-4" />, title === 'Компании' || title === 'Карточка компании')}
          {showSettings && (
            <>
              <div className="px-3 pt-4 pb-1 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Настройки
              </div>
              {canUsers && navItem('/settings/users', 'Пользователи', <Users className="h-4 w-4" />, title === 'Пользователи')}
              {canUsers && navItem('/settings/roles', 'Роли и права', <ShieldCheck className="h-4 w-4" />, title === 'Роли и права' || title === 'Роль')}
              {canUsers && navItem('/settings/departments', 'Отделы', <Network className="h-4 w-4" />, title === 'Отделы')}
              {canSettings && navItem('/settings/lead-statuses', 'Статусы лидов', <Target className="h-4 w-4" />, title === 'Статусы лидов')}
              {canSettings && navItem('/settings/pipelines', 'Воронки', <Workflow className="h-4 w-4" />, title === 'Воронки и причины отказа')}
              {canSettings && navItem('/settings/integrations', 'Интеграции', <Plug className="h-4 w-4" />, title === 'Интеграции')}
              {canSettings && navItem('/settings/audit', 'Журнал аудита', <ScrollText className="h-4 w-4" />, title === 'Журнал аудита')}
              {canSettings && navItem('/settings/organization', 'Организация', <Building2 className="h-4 w-4" />, title === 'Организация')}
            </>
          )}
            <div className="mt-auto px-3 py-2 text-xs text-muted-foreground">
            <Settings className="h-3 w-3 inline mr-1" />
            v1 · Этап 6
          </div>
        </aside>

        {/* Сайдбар — мобильный */}
        {menuOpen && (
          <div className="fixed inset-0 z-40 md:hidden" onClick={() => setMenuOpen(false)}>
            <div className="absolute inset-0 bg-black/40" />
            <aside
              className="absolute left-0 top-0 bottom-0 w-64 bg-background border-r p-3 flex flex-col gap-1"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-3 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide">CRM</div>
              {navItem('/', 'Рабочий стол', <Home className="h-4 w-4" />, title === 'Рабочий стол')}
              {canLeads && navItem('/leads', 'Лиды', <Target className="h-4 w-4" />, title === 'Лиды' || title === 'Карточка лида' || title === 'Статусы лидов')}
              {canDeals && navItem('/deals', 'Сделки', <Workflow className="h-4 w-4" />, title === 'Сделки' || title === 'Карточка сделки' || title === 'Воронки и причины отказа')}
              {canActivities && navItem('/activities', 'Дела', <ListTodo className="h-4 w-4" />, title === 'Дела')}
              {canCalendar && navItem('/calendar', 'Календарь', <CalendarDays className="h-4 w-4" />, title === 'Календарь')}
              {canContacts && navItem('/contacts', 'Контакты', <Contact className="h-4 w-4" />, title === 'Контакты' || title === 'Карточка контакта')}
              {canCompanies && navItem('/companies', 'Компании', <Briefcase className="h-4 w-4" />, title === 'Компании' || title === 'Карточка компании')}
              {showSettings && (
                <>
                  <div className="px-3 pt-4 pb-1 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                    Настройки
                  </div>
                  {canUsers && navItem('/settings/users', 'Пользователи', <Users className="h-4 w-4" />, title === 'Пользователи')}
                  {canUsers && navItem('/settings/roles', 'Роли и права', <ShieldCheck className="h-4 w-4" />, title === 'Роли и права')}
                  {canUsers && navItem('/settings/departments', 'Отделы', <Network className="h-4 w-4" />, title === 'Отделы')}
                  {canSettings && navItem('/settings/lead-statuses', 'Статусы лидов', <Target className="h-4 w-4" />, title === 'Статусы лидов')}
                  {canSettings && navItem('/settings/pipelines', 'Воронки', <Workflow className="h-4 w-4" />, title === 'Воронки и причины отказа')}
                  {canSettings && navItem('/settings/integrations', 'Интеграции', <Plug className="h-4 w-4" />, title === 'Интеграции')}
                  {canSettings && navItem('/settings/audit', 'Журнал аудита', <ScrollText className="h-4 w-4" />, title === 'Журнал аудита')}
                  {canSettings && navItem('/settings/organization', 'Организация', <Building2 className="h-4 w-4" />, title === 'Организация')}
                </>
              )}
            </aside>
          </div>
        )}

        <main className="flex-1 min-w-0 p-4 md:p-6">{children}</main>
      </div>
    </div>
  )
}
