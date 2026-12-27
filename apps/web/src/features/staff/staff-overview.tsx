import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useSession } from '@/features/auth/session';
import { visibleStaffModules } from '@/features/staff/staff-modules';

export function StaffOverview() {
  const { t } = useTranslation('staff');
  const { user } = useSession();
  const modules = user ? visibleStaffModules(user.role) : [];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-extrabold tracking-tight">{t('Staff workspace')}</h1>
      <section aria-label={t('Staff tools')} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {modules.map((m) => (
          <Link
            key={m.path}
            to={m.path}
            className="flex items-start gap-3 rounded-2xl border border-border bg-card p-5 transition-colors hover:bg-white/5"
          >
            <m.icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
            <span>
              <span className="block font-semibold">
                {/* i18n-dynamic */}
                {t(m.label)}
              </span>
              <span className="mt-1 block text-sm text-muted-foreground">
                {/* i18n-dynamic */}
                {t(m.description)}
              </span>
            </span>
          </Link>
        ))}
      </section>
    </div>
  );
}
