import { ShieldCheckIcon, TicketIcon, UserIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NavLink, Outlet } from 'react-router';
import { Container, headerOffset } from '@/components/layout/container';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';

const accountNavItems = [
  { label: tKey('Profile', 'account'), to: '/account', end: true, icon: UserIcon },
  { label: tKey('Bookings', 'account'), to: '/account/orders', end: false, icon: TicketIcon },
  {
    label: tKey('Security', 'account'),
    to: '/account/security',
    end: false,
    icon: ShieldCheckIcon,
  },
] as const;

export function AccountLayout() {
  const { t } = useTranslation(['account', 'common']);

  return (
    <Container className={cn(headerOffset, 'pb-12 lg:pb-16')}>
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground">{t('Account')}</h1>
          <p className="text-sm text-muted-foreground">
            {t('Manage your personal details and account security.')}
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-[220px_minmax(0,1fr)] md:items-start">
          <nav
            aria-label={t('Account sections')}
            className="flex gap-2 overflow-x-auto rounded-2xl border border-border bg-panel p-2 md:flex-col md:overflow-visible"
          >
            {accountNavItems.map(({ label, to, end, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  cn(
                    'inline-flex shrink-0 items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors',
                    isActive
                      ? 'bg-primary text-primary-foreground'
                      : 'text-soft-foreground hover:bg-surface-2 hover:text-foreground',
                  )
                }
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                {t(label)}
              </NavLink>
            ))}
          </nav>

          <div className="min-w-0">
            <Outlet />
          </div>
        </div>
      </div>
    </Container>
  );
}
