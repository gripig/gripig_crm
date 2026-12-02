'use client'

import { Users, Building2, ShieldCheck, Network, ArrowRight, Contact, Briefcase, Target, Workflow, ListTodo, CalendarDays } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { useSession, useHasPerm } from '@/hooks/use-session'
import { useHashRoute } from '@/hooks/use-hash-route'

export function HomeView() {
  const { data } = useSession()
  const hasPerm = useHasPerm()
  const { navigate } = useHashRoute()
  const user = data!.user

  const links: { to: string; label: string; icon: React.ReactNode; visible: boolean }[] = [
    { to: '/leads', label: 'Лиды', icon: <Target className="h-4 w-4" />, visible: hasPerm('leads', 'view') },
    { to: '/deals', label: 'Сделки', icon: <Workflow className="h-4 w-4" />, visible: hasPerm('deals', 'view') },
    { to: '/activities', label: 'Дела', icon: <ListTodo className="h-4 w-4" />, visible: hasPerm('activities', 'view') || hasPerm('calendar', 'view') },
    { to: '/calendar', label: 'Календарь', icon: <CalendarDays className="h-4 w-4" />, visible: hasPerm('calendar', 'view') },
    { to: '/contacts', label: 'Контакты', icon: <Contact className="h-4 w-4" />, visible: hasPerm('contacts', 'view') },
    { to: '/companies', label: 'Компании', icon: <Briefcase className="h-4 w-4" />, visible: hasPerm('companies', 'view') },
    { to: '/settings/users', label: 'Пользователи', icon: <Users className="h-4 w-4" />, visible: hasPerm('users', 'view') },
    { to: '/settings/roles', label: 'Роли и права', icon: <ShieldCheck className="h-4 w-4" />, visible: hasPerm('users', 'view') },
    { to: '/settings/departments', label: 'Отделы', icon: <Network className="h-4 w-4" />, visible: hasPerm('users', 'view') },
    { to: '/settings/organization', label: 'Организация', icon: <Building2 className="h-4 w-4" />, visible: hasPerm('settings', 'view') },
  ]
  const visible = links.filter((l) => l.visible)

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Здравствуйте, {[user.lastName, user.firstName].filter(Boolean).join(' ') || user.email}</CardTitle>
          <CardDescription>
            {data!.organization.name}
            {user.isSuperAdmin ? ' · Суперадминистратор' : user.roles.length ? ` · ${user.roles.map((r) => r.name).join(', ')}` : ''}
          </CardDescription>
        </CardHeader>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2">
        {visible.map((link) => (
          <Card key={link.to} className="hover:bg-accent/40 transition-colors">
            <CardContent className="p-4">
              <button
                className="flex w-full items-center justify-between text-sm font-medium"
                onClick={() => navigate(link.to)}
              >
                <span className="flex items-center gap-2">
                  {link.icon}
                  {link.label}
                </span>
                <ArrowRight className="h-4 w-4 text-muted-foreground" />
              </button>
            </CardContent>
          </Card>
        ))}
        {visible.length === 0 && (
          <Card>
            <CardContent className="p-4 text-sm text-muted-foreground">
              Доступные вам разделы появятся здесь после настройки прав. Обратитесь к суперадминистратору.
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
