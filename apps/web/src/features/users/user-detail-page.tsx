import { ArrowLeftIcon, RotateCwIcon } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { useGetUser } from '@/api/generated/endpoints/users/users';
import { ErrorCode } from '@/api/generated/model';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { UserDetailView } from '@/features/users/user-detail-view';
import { userQueryKeys } from '@/features/users/users.queries';
import { isUuid, resolveUsersReturnTo } from '@/features/users/users.search';

function UserDetailSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading user details" className="space-y-6">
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
  const { id } = useParams();
  const location = useLocation();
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

  return (
    <div className="space-y-5">
      <div>
        <Button variant="ghost" size="sm" asChild className="-ml-2.5 text-muted-foreground">
          <Link to={backTo}>
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            Back to users
          </Link>
        </Button>
      </div>

      {isNotFound ? (
        <Alert variant="error">
          <AlertTitle>User not found</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>This user could not be found. It may have been removed or the link is invalid.</p>
            <Button variant="outline" size="sm" asChild>
              <Link to={backTo}>Return to user list</Link>
            </Button>
          </AlertDescription>
        </Alert>
      ) : detailQuery.isLoading ? (
        <UserDetailSkeleton />
      ) : detailQuery.error ? (
        <Alert variant="error">
          <AlertTitle>Could not load user</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>{getErrorMessage(detailQuery.error)}</p>
            <Button variant="outline" size="sm" onClick={() => void detailQuery.refetch()}>
              <RotateCwIcon className="size-4" aria-hidden="true" />
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      ) : detailQuery.data ? (
        <UserDetailView user={detailQuery.data.data} />
      ) : null}
    </div>
  );
}
