import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useGetCinema } from '@/api/generated/endpoints/cinemas/cinemas';
import type { UserAdmin } from '@/api/generated/model';
import { Skeleton } from '@/components/ui/skeleton';
import { UserRoleBadge, UserStatusBadge } from '@/features/users/user-badges';
import { cn } from '@/lib/cn';
import { formatDate, formatTime } from '@/lib/format';

type UserDetailViewProps = {
  user: UserAdmin;
  /** Extension slot for #141 and #142 header actions; omitted in read-only #140. */
  actions?: ReactNode;
  /** Extension slot for #141 and #142 detail sections; omitted in read-only #140. */
  children?: ReactNode;
};

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-border py-3 last:border-b-0 sm:grid-cols-[8.5rem_1fr] sm:items-start sm:gap-3">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm text-foreground">{children}</dd>
    </div>
  );
}

function AssignedCinemaValue({ cinemaId }: { cinemaId: string | null }) {
  const { t } = useTranslation('admin');
  const cinemaQuery = useGetCinema(cinemaId ?? '', {
    query: {
      enabled: Boolean(cinemaId),
      retry: false,
      staleTime: 5 * 60_000,
    },
  });

  if (!cinemaId) {
    return <span className="text-muted-foreground">{t('Not assigned')}</span>;
  }

  const cinema = cinemaQuery.data?.data;
  return (
    <div className="space-y-1">
      {cinemaQuery.isLoading ? (
        <Skeleton className="h-4 w-44" />
      ) : cinema ? (
        <p className="font-medium text-foreground">
          {cinema.name}
          <span className="font-normal text-muted-foreground"> · {cinema.province}</span>
        </p>
      ) : null}
      <code className="block font-mono text-xs break-all text-muted-foreground">{cinemaId}</code>
    </div>
  );
}

/**
 * Shared read-only user detail layout owned by #140 and reused by #141 and #142.
 * Intentionally excludes authentication credentials/providers and tokens.
 */
export function UserDetailView({ user, actions, children }: UserDetailViewProps) {
  const { t } = useTranslation('admin');
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-extrabold tracking-tight break-words">{user.fullName}</h1>
            <UserRoleBadge role={user.role} />
            <UserStatusBadge status={user.status} />
          </div>
          <p className="text-sm break-all text-muted-foreground">{user.email}</p>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section
          aria-labelledby="user-profile-heading"
          className="rounded-2xl border border-border bg-panel p-5"
        >
          <h2 id="user-profile-heading" className="text-base font-semibold text-foreground">
            {t('Profile')}
          </h2>
          <dl className="mt-3">
            <DetailRow label={t('Full name')}>
              <span className="break-words">{user.fullName}</span>
            </DetailRow>
            <DetailRow label={t('Email')}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="break-all">{user.email}</span>
                <span
                  className={cn(
                    'inline-flex items-center rounded-sm px-2 py-0.5 text-xs font-medium',
                    user.emailVerified
                      ? 'bg-success/15 text-success'
                      : 'bg-warning/15 text-warning',
                  )}
                >
                  {user.emailVerified ? t('Verified') : t('Unverified')}
                </span>
              </div>
            </DetailRow>
            <DetailRow label={t('Phone')}>
              {user.phone ? (
                <span className="tabular-nums">{user.phone}</span>
              ) : (
                <span className="text-muted-foreground">{t('Not provided')}</span>
              )}
            </DetailRow>
            <DetailRow label={t('Date of birth')}>
              {user.dateOfBirth ? (
                <span className="tabular-nums">{formatDate(user.dateOfBirth)}</span>
              ) : (
                <span className="text-muted-foreground">{t('Not provided')}</span>
              )}
            </DetailRow>
          </dl>
        </section>

        <section
          aria-labelledby="user-account-heading"
          className="rounded-2xl border border-border bg-panel p-5"
        >
          <h2 id="user-account-heading" className="text-base font-semibold text-foreground">
            {t('Account & assignment')}
          </h2>
          <dl className="mt-3">
            <DetailRow label={t('Role')}>
              <UserRoleBadge role={user.role} />
            </DetailRow>
            <DetailRow label={t('Status')}>
              <UserStatusBadge status={user.status} />
            </DetailRow>
            <DetailRow label={t('Assigned cinema')}>
              <AssignedCinemaValue cinemaId={user.cinemaId} />
            </DetailRow>
            <DetailRow label={t('User ID')}>
              <code className="font-mono text-xs break-all text-soft-foreground">{user.id}</code>
            </DetailRow>
            <DetailRow label={t('Created')}>
              <span className="tabular-nums text-soft-foreground">
                {formatDate(user.createdAt)} {formatTime(user.createdAt)} (UTC+7)
              </span>
            </DetailRow>
            <DetailRow label={t('Last updated')}>
              <span className="tabular-nums text-soft-foreground">
                {formatDate(user.updatedAt)} {formatTime(user.updatedAt)} (UTC+7)
              </span>
            </DetailRow>
          </dl>
        </section>
      </div>

      {children}
    </div>
  );
}
