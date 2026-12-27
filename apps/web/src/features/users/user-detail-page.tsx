import { can, isCinemaRole } from '@repo/contracts';
import {
  ArrowLeftIcon,
  BanIcon,
  Building2Icon,
  KeyRoundIcon,
  PencilIcon,
  RotateCwIcon,
  ShieldCheckIcon,
  ShieldIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useParams } from 'react-router';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { useGetUser } from '@/api/generated/endpoints/users/users';
import { ErrorCode, UserAdminRole, UserAdminStatus } from '@/api/generated/model';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useSession } from '@/features/auth/session';
import { AssignCinemaDialog } from '@/features/users/assign-cinema-dialog';
import { BanUserDialog, UnbanUserDialog } from '@/features/users/ban-user-dialog';
import { ChangeUserRoleDialog } from '@/features/users/change-user-role-dialog';
import { EditUserProfileDialog } from '@/features/users/edit-user-profile-dialog';
import { ResetUserPasswordDialog } from '@/features/users/reset-user-password-dialog';
import { UserDetailView } from '@/features/users/user-detail-view';
import { userQueryKeys } from '@/features/users/users.queries';
import { isUuid, resolveUsersReturnTo } from '@/features/users/users.search';

type ActiveDialog = 'edit' | 'role' | 'cinema' | 'password' | 'ban' | 'unban' | null;

function UserDetailSkeleton() {
  const { t } = useTranslation('admin');
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={t('Loading user details')}
      className="space-y-6"
    >
      <div className="space-y-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-72" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-2xl border border-border bg-panel p-5">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
        <div className="space-y-4 rounded-2xl border border-border bg-panel p-5">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-3/4" />
        </div>
      </div>
    </div>
  );
}

export function UserDetailPage() {
  const { t } = useTranslation('admin');
  const { id } = useParams();
  const location = useLocation();
  const { user: currentUser } = useSession();
  const [activeDialog, setActiveDialog] = useState<ActiveDialog>(null);
  const backTo = resolveUsersReturnTo(location.state);
  const validId = typeof id === 'string' && isUuid(id);

  const detailQuery = useGetUser(validId ? id : '', {
    query: {
      queryKey: userQueryKeys.detail(validId ? id : ''),
      enabled: validId,
    },
  });

  const isNotFound =
    !validId ||
    (detailQuery.error instanceof ApiError &&
      (detailQuery.error.code === ErrorCode.USERNOT_FOUND || detailQuery.error.status === 404));

  const user = detailQuery.data?.data;
  const canUpdate = currentUser !== null && can(currentUser.role, 'users:update');
  const canChangeRole = currentUser !== null && can(currentUser.role, 'users:update-role');
  const canUpdateCinema = Boolean(
    user &&
    currentUser !== null &&
    can(currentUser.role, 'users:update-cinema') &&
    isCinemaRole(user.role),
  );
  const canBan = currentUser !== null && can(currentUser.role, 'users:ban');
  const canResetPassword = Boolean(user && canUpdate && user.role !== UserAdminRole.customer);

  const hasAnyAction = canUpdate || canChangeRole || canUpdateCinema || canBan;

  const actions =
    user && hasAnyAction ? (
      <>
        {canUpdate ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setActiveDialog('edit')}>
            <PencilIcon className="size-4" aria-hidden="true" />
            {t('Edit profile')}
          </Button>
        ) : null}
        {canChangeRole ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setActiveDialog('role')}>
            <ShieldIcon className="size-4" aria-hidden="true" />
            {t('Change role')}
          </Button>
        ) : null}
        {canUpdateCinema ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setActiveDialog('cinema')}
          >
            <Building2Icon className="size-4" aria-hidden="true" />
            {t('Reassign cinema')}
          </Button>
        ) : null}
        {canResetPassword ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setActiveDialog('password')}
          >
            <KeyRoundIcon className="size-4" aria-hidden="true" />
            {t('Reset password')}
          </Button>
        ) : null}
        {canBan ? (
          user.status === UserAdminStatus.banned ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setActiveDialog('unban')}
            >
              <ShieldCheckIcon className="size-4" aria-hidden="true" />
              {t('Unban user')}
            </Button>
          ) : (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => setActiveDialog('ban')}
            >
              <BanIcon className="size-4" aria-hidden="true" />
              {t('Ban user')}
            </Button>
          )
        ) : null}
      </>
    ) : undefined;

  return (
    <div className="space-y-5">
      <div>
        <Button variant="ghost" size="sm" asChild className="-ml-2.5 text-muted-foreground">
          <Link to={backTo}>
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            {t('Back to users')}
          </Link>
        </Button>
      </div>

      {isNotFound ? (
        <Alert variant="error">
          <AlertTitle>{t('User not found')}</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>
              {t('This user could not be found. It may have been removed or the link is invalid.')}
            </p>
            <Button variant="outline" size="sm" asChild>
              <Link to={backTo}>{t('Return to user list')}</Link>
            </Button>
          </AlertDescription>
        </Alert>
      ) : detailQuery.isLoading ? (
        <UserDetailSkeleton />
      ) : detailQuery.error ? (
        <Alert variant="error">
          <AlertTitle>{t('Could not load user')}</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>{getErrorMessage(detailQuery.error)}</p>
            <Button variant="outline" size="sm" onClick={() => void detailQuery.refetch()}>
              <RotateCwIcon className="size-4" aria-hidden="true" />
              {t('Try again')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : user ? (
        <>
          <UserDetailView user={user} actions={actions} />

          {canUpdate ? (
            <EditUserProfileDialog
              open={activeDialog === 'edit'}
              onOpenChange={(next) => {
                if (!next) setActiveDialog(null);
              }}
              user={user}
            />
          ) : null}

          {canChangeRole ? (
            <ChangeUserRoleDialog
              open={activeDialog === 'role'}
              onOpenChange={(next) => {
                if (!next) setActiveDialog(null);
              }}
              user={user}
            />
          ) : null}

          {canUpdateCinema ? (
            <AssignCinemaDialog
              open={activeDialog === 'cinema'}
              onOpenChange={(next) => {
                if (!next) setActiveDialog(null);
              }}
              user={user}
            />
          ) : null}

          {canResetPassword ? (
            <ResetUserPasswordDialog
              open={activeDialog === 'password'}
              onOpenChange={(next) => {
                if (!next) setActiveDialog(null);
              }}
              user={user}
            />
          ) : null}

          {canBan ? (
            <>
              <BanUserDialog
                open={activeDialog === 'ban'}
                onOpenChange={(next) => {
                  if (!next) setActiveDialog(null);
                }}
                user={user}
              />
              <UnbanUserDialog
                open={activeDialog === 'unban'}
                onOpenChange={(next) => {
                  if (!next) setActiveDialog(null);
                }}
                user={user}
              />
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
