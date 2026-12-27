import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { visibleAdminModules } from '@/features/admin/admin-modules';
import { useSession } from '@/features/auth/session';
import { getRoleLabel } from '@/layouts/role-label';

export function AdminOverview() {
  const { t } = useTranslation('admin');
  const { user } = useSession();
  const modules = user ? visibleAdminModules(user.role) : [];

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold tracking-tight">{t('Administration')}</h1>
        <p className="text-sm text-muted-foreground">
          {user
            ? t('Signed in as {{fullName}} ({{role}}).', {
                fullName: user.fullName,
                role: getRoleLabel(user.role, t).toLowerCase(),
              })
            : t('Pick a section to manage.')}
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {modules.map((m) => (
          <Link
            key={m.path}
            to={`/admin/${m.path}`}
            className="flex items-start gap-3 rounded-2xl border border-border bg-card p-5 transition-colors hover:bg-white/5"
          >
            <m.icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
            <span>
              {/* i18n-dynamic */}
              <span className="block font-semibold">{t(m.label)}</span>
              <span className="mt-1 block text-sm text-muted-foreground">{t(m.description)}</span>
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
