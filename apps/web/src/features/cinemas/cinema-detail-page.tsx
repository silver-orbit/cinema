import { zodResolver } from '@hookform/resolvers/zod';
import { can } from '@repo/contracts';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftIcon,
  BanIcon,
  Building2Icon,
  DoorOpenIcon,
  Loader2Icon,
  LockIcon,
  OctagonXIcon,
  PauseCircleIcon,
  PlayCircleIcon,
  PopcornIcon,
  RotateCwIcon,
  Trash2Icon,
} from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import {
  getGetCinemaQueryKey,
  getListCatalogCinemasQueryKey,
  getListCinemasQueryKey,
  useDeleteCinema,
  useGetCinema,
  useUpdateCinema,
} from '@/api/generated/endpoints/cinemas/cinemas';
import { CinemaAdminStatus, ErrorCode, type CinemaAdmin } from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useSession } from '@/features/auth/session';
import {
  cinemaFormSchema,
  cinemaToFormValues,
  diffCinemaUpdate,
  isUuid,
  slugifyCinemaName,
  type CinemaFormValues,
} from '@/features/cinemas/cinema.schema';
import { CinemaStatusBadge } from '@/features/cinemas/cinema-status-badge';
import { sanitizeCinemasReturnTo } from '@/features/cinemas/cinemas.search';
import { formatDate } from '@/lib/format';

const FORM_FIELDS = ['name', 'slug', 'streetAddress', 'ward', 'province', 'phone'] as const;

type PendingLifecycle = 'activate' | 'deactivate' | 'close' | 'delete';

export function CinemaDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useSession();

  const canManage = !!user && can(user.role, 'cinemas:manage');
  const canReadConcessions = !!user && can(user.role, 'concessions:read');
  const validId = isUuid(id);
  const returnTo = sanitizeCinemasReturnTo(
    (location.state as { returnTo?: unknown } | null)?.returnTo,
  );

  const cinemaQuery = useGetCinema(validId ? id : '', {
    query: { enabled: validId },
  });

  const isNotFound =
    !validId ||
    (cinemaQuery.error instanceof ApiError &&
      (cinemaQuery.error.status === 404 || cinemaQuery.error.code === ErrorCode.CINEMANOT_FOUND));

  const cinema = cinemaQuery.data?.data;

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <Button asChild variant="ghost" size="sm" className="-ml-2.5 h-8 text-muted-foreground">
          <Link to={returnTo}>
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            Back to cinemas
          </Link>
        </Button>
        <h1 className="text-2xl font-extrabold tracking-tight">
          {cinema ? cinema.name : 'Cinema details'}
        </h1>
        {cinema ? (
          <p className="text-sm text-muted-foreground">
            {cinema.streetAddress}, {cinema.ward}, {cinema.province}
          </p>
        ) : null}
      </div>

      {isNotFound ? (
        <div className="rounded-xl border border-border bg-panel p-8 text-center">
          <h2 className="text-lg font-bold text-foreground">Cinema not found</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            This cinema does not exist, was deleted or is outside your assigned scope.
          </p>
          <Button asChild variant="outline" className="mt-4">
            <Link to={returnTo}>Return to cinemas</Link>
          </Button>
        </div>
      ) : cinemaQuery.isPending ? (
        <div role="status" aria-busy="true" aria-label="Loading cinema" className="space-y-4">
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-80 w-full rounded-xl" />
        </div>
      ) : cinemaQuery.isError ? (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-error">
            <span>{getErrorMessage(cinemaQuery.error)}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={cinemaQuery.isFetching}
              onClick={() => void cinemaQuery.refetch()}
            >
              <RotateCwIcon className="size-3.5" aria-hidden="true" />
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      ) : cinema ? (
        <CinemaDetailEditor
          key={cinema.id}
          cinema={cinema}
          canManage={canManage}
          canReadConcessions={canReadConcessions}
          returnTo={returnTo}
          onDeleted={() => {
            void navigate(returnTo, { replace: true });
          }}
        />
      ) : null}
    </div>
  );
}

function CinemaDetailEditor({
  cinema,
  canManage,
  canReadConcessions,
  returnTo,
  onDeleted,
}: {
  cinema: CinemaAdmin;
  canManage: boolean;
  canReadConcessions: boolean;
  returnTo: string;
  onDeleted: () => void;
}) {
  const queryClient = useQueryClient();
  const isClosed = cinema.status === CinemaAdminStatus.closed;
  const readOnly = !canManage || isClosed;

  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingLifecycle | null>(null);

  const form = useForm<CinemaFormValues>({
    resolver: zodResolver(cinemaFormSchema),
    defaultValues: cinemaToFormValues(cinema),
  });

  const invalidateCinemas = () => {
    void queryClient.invalidateQueries({ queryKey: getListCinemasQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getListCatalogCinemasQueryKey() });
  };

  const updateMutation = useUpdateCinema({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(getGetCinemaQueryKey(response.data.id), response);
        invalidateCinemas();
        setActionError(null);
      },
    },
  });

  const deleteMutation = useDeleteCinema({
    mutation: {
      onSuccess: (_data, variables) => {
        queryClient.removeQueries({ queryKey: getGetCinemaQueryKey(variables.id) });
        invalidateCinemas();
        toast.success('Draft cinema deleted');
        onDeleted();
      },
    },
  });

  const saving = updateMutation.isPending && pendingAction === null;
  const busy = updateMutation.isPending || deleteMutation.isPending;
  const disabled = readOnly || busy;

  const watched = useWatch({ control: form.control });
  const currentValues: CinemaFormValues = {
    name: watched.name ?? '',
    slug: watched.slug ?? '',
    streetAddress: watched.streetAddress ?? '',
    ward: watched.ward ?? '',
    province: watched.province ?? '',
    phone: watched.phone ?? '',
  };

  const hasChanges = !isClosed && Object.keys(diffCinemaUpdate(cinema, currentValues)).length > 0;

  const onSubmit = form.handleSubmit((values) => {
    if (readOnly) return;
    setFormError(null);
    setActionError(null);

    const body = diffCinemaUpdate(cinema, values);
    if (Object.keys(body).length === 0) return;

    updateMutation.mutate(
      { id: cinema.id, data: body },
      {
        onSuccess: (response) => {
          form.reset(cinemaToFormValues(response.data));
          setFormError(null);
          toast.success('Cinema saved');
        },
        onError: (error) => {
          if (error instanceof ApiError) {
            if (error.code === ErrorCode.CINEMASLUG_TAKEN) {
              form.setError('slug', { message: getErrorMessage(error) });
              return;
            }
            if (error.code === ErrorCode.CINEMACLOSED) {
              setFormError(getErrorMessage(error));
              void queryClient.invalidateQueries({ queryKey: getGetCinemaQueryKey(cinema.id) });
              return;
            }
            if (error.code === ErrorCode.CINEMANOT_FOUND) {
              toast.error(getErrorMessage(error));
              invalidateCinemas();
              setFormError(getErrorMessage(error));
              return;
            }
          }
          const fieldErrors = toFieldErrors(error);
          let applied = false;
          for (const field of FORM_FIELDS) {
            if (fieldErrors[field]) {
              form.setError(field, { message: fieldErrors[field] });
              applied = true;
            }
          }
          if (!applied) setFormError(getErrorMessage(error));
        },
      },
    );
  });

  const handleLifecycleConfirm = async () => {
    if (!pendingAction) return;
    setActionError(null);
    const action = pendingAction;
    try {
      if (action === 'delete') {
        await deleteMutation.mutateAsync({ id: cinema.id });
        return;
      }
      const nextStatus =
        action === 'activate'
          ? CinemaAdminStatus.active
          : action === 'deactivate'
            ? CinemaAdminStatus.inactive
            : CinemaAdminStatus.closed;
      const response = await updateMutation.mutateAsync({
        id: cinema.id,
        data: { status: nextStatus },
      });
      if (action === 'close') {
        // Closing permanently locks the form to read-only, so show the persisted record.
        form.reset(cinemaToFormValues(response.data));
        setFormError(null);
      }
      toast.success(
        action === 'activate'
          ? 'Cinema is now active'
          : action === 'deactivate'
            ? 'Cinema deactivated'
            : 'Cinema permanently closed',
      );
    } catch (error) {
      let message = getErrorMessage(error);
      if (error instanceof ApiError) {
        if (error.code === ErrorCode.CINEMASCHEDULED) {
          message =
            action === 'deactivate'
              ? 'Cannot deactivate this cinema while running or upcoming screenings exist. Cancel or finish those screenings first.'
              : 'Cannot close this cinema while running or upcoming screenings exist. Cancel or finish those screenings first.';
        } else if (error.code === ErrorCode.CINEMAIN_USE) {
          message =
            action === 'close'
              ? 'Cannot close this cinema while employees are still assigned to it. Reassign those employees first.'
              : 'Cannot delete this draft while rooms, assigned employees, screenings or related records still reference it.';
        }
      }
      setActionError(message);
      toast.error(message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-panel p-4">
        <div className="flex flex-wrap items-center gap-3">
          <CinemaStatusBadge status={cinema.status} />
          <span className="font-mono text-xs text-muted-foreground">{cinema.slug}</span>
          <span className="text-xs text-muted-foreground">
            Created {formatDate(cinema.createdAt)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to={`/admin/cinemas/${cinema.id}/rooms`}>
              <DoorOpenIcon className="size-4" aria-hidden="true" />
              Manage rooms
            </Link>
          </Button>
          {canReadConcessions ? (
            <Button asChild variant="outline" size="sm">
              <Link to={`/admin/cinemas/${cinema.id}/concessions`} state={{ returnTo }}>
                <PopcornIcon className="size-4" aria-hidden="true" />
                Concessions
              </Link>
            </Button>
          ) : null}

          {canManage &&
          (cinema.status === CinemaAdminStatus.draft ||
            cinema.status === CinemaAdminStatus.inactive) ? (
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() => setPendingAction('activate')}
            >
              <PlayCircleIcon className="size-4" aria-hidden="true" />
              {cinema.status === CinemaAdminStatus.inactive
                ? 'Reactivate cinema'
                : 'Activate cinema'}
            </Button>
          ) : null}

          {canManage && cinema.status === CinemaAdminStatus.active ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => setPendingAction('deactivate')}
            >
              <PauseCircleIcon className="size-4" aria-hidden="true" />
              Deactivate cinema
            </Button>
          ) : null}

          {canManage && cinema.status === CinemaAdminStatus.inactive ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={busy}
              onClick={() => setPendingAction('close')}
            >
              <BanIcon className="size-4" aria-hidden="true" />
              Close cinema
            </Button>
          ) : null}

          {canManage && cinema.status === CinemaAdminStatus.draft ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={busy}
              onClick={() => setPendingAction('delete')}
            >
              <Trash2Icon className="size-4" aria-hidden="true" />
              Delete draft
            </Button>
          ) : null}
        </div>
      </div>

      {isClosed ? (
        <Alert>
          <LockIcon aria-hidden="true" />
          <AlertDescription>
            This cinema is permanently closed and read-only. Details and status can no longer be
            modified.
          </AlertDescription>
        </Alert>
      ) : !canManage ? (
        <Alert>
          <Building2Icon aria-hidden="true" />
          <AlertDescription>
            Read-only view. Only administrators can edit cinema details or change operational
            status.
          </AlertDescription>
        </Alert>
      ) : null}

      {actionError ? (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="text-error">{actionError}</AlertDescription>
        </Alert>
      ) : null}

      {formError ? (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="text-error">{formError}</AlertDescription>
        </Alert>
      ) : null}

      <Form {...form}>
        <form onSubmit={onSubmit} noValidate className="space-y-6">
          <section className="space-y-4 rounded-xl border border-border bg-panel p-5">
            <div>
              <h2 className="text-base font-bold text-foreground">Cinema details</h2>
              <p className="text-xs text-muted-foreground">
                Location and contact information shown across admin tools and the public catalog.
              </p>
            </div>

            <div className="grid items-start gap-4 md:grid-cols-2">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Cinema name <span className="text-required">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input disabled={disabled} aria-required="true" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="slug"
                render={({ field }) => (
                  <FormItem>
                    <div className="flex items-center justify-between gap-2">
                      <FormLabel>
                        Slug <span className="text-required">*</span>
                      </FormLabel>
                      {!readOnly ? (
                        <button
                          type="button"
                          disabled={disabled || currentValues.name.trim().length === 0}
                          className="text-xs font-medium text-primary hover:underline disabled:opacity-50"
                          onClick={() => {
                            form.setValue('slug', slugifyCinemaName(form.getValues('name')), {
                              shouldDirty: true,
                              shouldValidate: true,
                            });
                          }}
                        >
                          Generate from name
                        </button>
                      ) : null}
                    </div>
                    <FormControl>
                      <Input
                        autoComplete="off"
                        disabled={disabled}
                        aria-required="true"
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>Lower-case URL segment used in public links.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="streetAddress"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Street address <span className="text-required">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input disabled={disabled} aria-required="true" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid items-start gap-4 md:grid-cols-3">
              <FormField
                control={form.control}
                name="ward"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Ward / Commune <span className="text-required">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input disabled={disabled} aria-required="true" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="province"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Province / City <span className="text-required">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input disabled={disabled} aria-required="true" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="phone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Contact phone</FormLabel>
                    <FormControl>
                      <Input
                        type="tel"
                        placeholder="1900 1234 (optional)"
                        disabled={disabled}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            {!readOnly ? (
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
                {hasChanges ? (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      form.reset(cinemaToFormValues(cinema));
                      setFormError(null);
                    }}
                  >
                    Discard changes
                  </Button>
                ) : null}
                <Button
                  type="submit"
                  disabled={busy || !hasChanges}
                  aria-busy={saving || undefined}
                >
                  {saving ? (
                    <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
                  ) : null}
                  {saving ? 'Saving…' : 'Save changes'}
                </Button>
              </div>
            ) : null}
          </section>
        </form>
      </Form>

      {canManage && !isClosed ? (
        <ConfirmDialog
          open={pendingAction !== null}
          onOpenChange={(open) => {
            if (!open) setPendingAction(null);
          }}
          variant={
            pendingAction === 'close' || pendingAction === 'delete' ? 'destructive' : 'default'
          }
          title={
            pendingAction === 'activate'
              ? `Activate "${cinema.name}"?`
              : pendingAction === 'deactivate'
                ? `Deactivate "${cinema.name}"?`
                : pendingAction === 'close'
                  ? `Permanently close "${cinema.name}"?`
                  : `Delete draft "${cinema.name}"?`
          }
          description={
            pendingAction === 'activate'
              ? 'Active cinemas appear in the public catalog and can schedule screenings.'
              : pendingAction === 'deactivate'
                ? 'Deactivating removes the cinema from the public catalog. Cinemas with running or upcoming screenings cannot be deactivated.'
                : pendingAction === 'close'
                  ? hasChanges
                    ? 'Unsaved form changes will be discarded. Closing is permanent and switches the cinema to read-only mode. Reassign employees and finish or cancel screenings before closing.'
                    : 'Closing is permanent and switches the cinema to read-only mode. Reassign employees and finish or cancel screenings before closing.'
                  : 'This cannot be undone. Draft cinemas with rooms, assigned employees or screenings cannot be deleted.'
          }
          confirmLabel={
            pendingAction === 'activate'
              ? 'Activate'
              : pendingAction === 'deactivate'
                ? 'Deactivate'
                : pendingAction === 'close'
                  ? 'Close permanently'
                  : 'Delete draft'
          }
          onConfirm={handleLifecycleConfirm}
        />
      ) : null}
    </div>
  );
}
