import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeftIcon, Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm, useFormState, useWatch, type FieldPath } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useBlocker, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { DIMENSIONS, EXPERIENCES, WEEKDAYS } from '@repo/contracts';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import {
  getGetPriceListQueryKey,
  getListPriceListsQueryKey,
  useCreatePriceList,
  useGetPriceList,
  useUpdatePriceList,
} from '@/api/generated/endpoints/pricing/pricing';
import { ErrorCode, type PriceListDetail } from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { isUuid } from '@/features/cinemas/cinema.schema';
import { PriceListDeleteDialog } from '@/features/pricing/price-list-delete-dialog';
import { PricePreviewPanel } from '@/features/pricing/price-preview-panel';
import {
  diffPriceList,
  priceListDefaults,
  priceListFormSchema,
  toCreatePayload,
  WEEKDAY_LABELS,
  type PriceListFormValues,
} from '@/features/pricing/price-list.schema';
import {
  invalidatePreviews,
  useAllCinemas,
  useAllSeatTypes,
} from '@/features/pricing/pricing.queries';
import { cn } from '@/lib/cn';

type GroupField =
  'seatPrices' | 'dimensionSurcharges' | 'experienceSurcharges' | 'weekdaySurcharges';

const GROUP_PATHS = new Set<GroupField>([
  'seatPrices',
  'dimensionSurcharges',
  'experienceSurcharges',
  'weekdaySurcharges',
]);

export function PriceListEditorPage() {
  const { t } = useTranslation('admin');
  const { id } = useParams();
  const isEdit = id !== undefined;
  const validId = isEdit && isUuid(id);
  const detailQuery = useGetPriceList(validId ? id : '', { query: { enabled: validId } });
  const isNotFound =
    (isEdit && !validId) ||
    (detailQuery.error instanceof ApiError &&
      (detailQuery.error.status === 404 ||
        detailQuery.error.code === ErrorCode.PRICE_LISTNOT_FOUND));

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <Button asChild variant="ghost" size="sm" className="-ml-2.5 h-8 text-muted-foreground">
          <Link to="/admin/pricing">
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            {t('Back to pricing')}
          </Link>
        </Button>
        <h1 className="text-2xl font-extrabold tracking-tight">
          {isEdit ? t('Price list') : t('New price list')}
        </h1>
      </div>

      {isNotFound ? (
        <div className="rounded-xl border border-border bg-panel p-8 text-center">
          <h2 className="text-lg font-bold text-foreground">{t('Price list not found')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('This price list does not exist or was deleted.')}
          </p>
          <Button asChild variant="outline" className="mt-4">
            <Link to="/admin/pricing">{t('Return to pricing')}</Link>
          </Button>
        </div>
      ) : isEdit && detailQuery.isPending ? (
        <div
          role="status"
          aria-busy="true"
          aria-label={t('Loading price list')}
          className="space-y-4"
        >
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
      ) : isEdit && detailQuery.isError ? (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-error">
            <span>{getErrorMessage(detailQuery.error)}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={detailQuery.isFetching}
              onClick={() => void detailQuery.refetch()}
            >
              {t('Try again')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <Editor key={detailQuery.data?.data.id ?? 'new'} detail={detailQuery.data?.data} />
      )}
    </div>
  );
}

function Editor({ detail }: { detail?: PriceListDetail }) {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isEdit = detail !== undefined;
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [leaveConfirm, setLeaveConfirm] = useState(false);
  const inFlight = useRef(false);
  const intentionalNav = useRef(false);
  // The diff baseline is the detail the edit session started on; a refetch with
  // newer data moves it only while the form is clean.
  const [baseline, setBaseline] = useState<PriceListDetail | undefined>(detail);
  const baselineValues = useMemo(() => priceListDefaults(baseline), [baseline]);
  // Updated only inside effects and submit handlers, never read during render.
  const saved = useRef<PriceListFormValues>(baselineValues);

  const form = useForm<PriceListFormValues>({
    resolver: zodResolver(priceListFormSchema),
    defaultValues: baselineValues,
  });
  const watched = useWatch({ control: form.control });
  const { isDirty: dirty } = useFormState({ control: form.control });

  const blocker = useBlocker(() => form.formState.isDirty && !intentionalNav.current);
  if (blocker.state === 'blocked' && !leaveConfirm) setLeaveConfirm(true);
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  useEffect(() => {
    if (!detail || detail === baseline || dirty) return;
    if (detail.updatedAt === baseline?.updatedAt) return;
    const next = priceListDefaults(detail);
    // Syncs the form store with refetched server data, which cannot be derived in render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBaseline(detail);
    saved.current = next;
    form.reset(next);
  }, [detail, baseline, dirty, form]);

  const cinemasQuery = useAllCinemas({ status: 'active' });
  const detailCinemaId = detail?.cinemaId;
  const cinemaOptions = useMemo(() => {
    // Keep a saved cinema selectable even when it is no longer active.
    const list = [...(cinemasQuery.data ?? [])];
    if (detailCinemaId && !list.some((c) => c.id === detailCinemaId)) {
      list.push({
        id: detailCinemaId,
        name: t('Cinema {{id}}…', { id: detailCinemaId.slice(0, 8) }),
      } as (typeof list)[number]);
    }
    return list;
  }, [cinemasQuery.data, detailCinemaId, t]);

  const seatTypesQuery = useAllSeatTypes();
  const seatRows = useMemo(() => {
    const rows = (seatTypesQuery.data ?? []).map((type) => ({
      code: type.code,
      label: `${type.name} (${type.code})`,
      hint: t('per seat · covers {{count}} person', { count: type.maxOccupancy }),
    }));
    // Codes saved on the list but gone from seat types must stay visible.
    for (const code of Object.keys(baselineValues.seatPrices)) {
      if (!rows.some((r) => r.code === code)) {
        rows.push({
          code,
          label: t('{{code}} (removed seat type)', { code }),
          hint: t('per seat'),
        });
      }
    }
    return rows;
  }, [seatTypesQuery.data, baselineValues.seatPrices, t]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: getListPriceListsQueryKey() });
    invalidatePreviews(queryClient);
  };

  const createMutation = useCreatePriceList({
    mutation: {
      onSuccess: (res) => {
        toast.success(t('Price list created'));
        invalidate();
        intentionalNav.current = true;
        navigate(`/admin/pricing/${res.data.id}`, { replace: true });
      },
    },
  });
  const updateMutation = useUpdatePriceList({
    mutation: {
      onSuccess: (res) => {
        toast.success(t('Price list saved'));
        if (detail) {
          queryClient.setQueryData(getGetPriceListQueryKey(detail.id), {
            success: true,
            data: res.data,
            message: res.message,
            timestamp: res.timestamp,
          });
        }
        invalidate();
      },
    },
  });
  const pending = createMutation.isPending || updateMutation.isPending;

  const handleError = (error: unknown, sent: ReturnType<typeof toCreatePayload>) => {
    if (!(error instanceof ApiError)) {
      setFormError(getErrorMessage(error));
      return;
    }
    const setField = (path: string, message: string) =>
      form.setError(path as FieldPath<PriceListFormValues>, { message });
    const ITEM_KEY: Record<GroupField, string> = {
      seatPrices: 'seatTypeCode',
      dimensionSurcharges: 'dimension',
      experienceSurcharges: 'experience',
      weekdaySurcharges: 'weekday',
    };
    const setGroupRow = (field: string, message: string) => {
      // 'seatPrices.0' points at the row actually sent, so map it back to its key.
      const match = /^(\w+)\.(\d+)$/.exec(field);
      if (!match) return false;
      const group = match[1] as GroupField;
      if (!GROUP_PATHS.has(group)) return false;
      const item = (sent[group] as Record<string, unknown>[] | undefined)?.[Number(match[2])];
      const key = item?.[ITEM_KEY[group]];
      if (key === undefined) return false;
      setField(`${group}.${String(key)}`, message);
      return true;
    };

    switch (error.code) {
      case ErrorCode.PRICE_LISTOVERLAP:
        setField('validFrom', getErrorMessage(error));
        setFormError(getErrorMessage(error));
        return;
      case ErrorCode.PRICE_LISTINVALID_DATES:
        setField('validTo', getErrorMessage(error));
        setFormError(t('Check the highlighted fields.'));
        return;
      case ErrorCode.PRICE_LISTCINEMA_NOT_FOUND:
        setField('cinemaId', getErrorMessage(error));
        setFormError(t('Check the highlighted fields.'));
        return;
      case ErrorCode.PRICE_LISTIN_USE:
        setFormError(getErrorMessage(error));
        return;
      case ErrorCode.PRICE_LISTSEAT_TYPE_NOT_FOUND: {
        let mapped = false;
        for (const detail of error.errors) {
          if (detail.field && setGroupRow(detail.field, detail.message)) mapped = true;
        }
        setFormError(mapped ? t('Check the highlighted fields.') : getErrorMessage(error));
        return;
      }
      default: {
        const fields = toFieldErrors(error);
        let mapped = false;
        for (const [field, message] of Object.entries(fields)) {
          if (setGroupRow(field, message)) {
            mapped = true;
          } else if (['name', 'cinemaId', 'validFrom', 'validTo', 'active'].includes(field)) {
            setField(field, message);
            mapped = true;
          }
        }
        setFormError(mapped ? t('Check the highlighted fields.') : getErrorMessage(error));
      }
    }
  };

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      await form.handleSubmit(async (values) => {
        setFormError(null);
        const payload = toCreatePayload(values);
        if (isEdit && detail && baseline) {
          const patch = diffPriceList(baseline, values);
          if (Object.keys(patch).length === 0) return;
          try {
            await updateMutation.mutateAsync({ id: detail.id, data: patch });
            saved.current = values;
            form.reset(values);
          } catch (err) {
            handleError(err, payload);
          }
          return;
        }
        try {
          await createMutation.mutateAsync({ data: payload });
          // Navigation happens in onSuccess; unmark dirty so the blocker stays quiet.
          form.reset(values);
        } catch (err) {
          handleError(err, payload);
        }
      })(e);
    } finally {
      inFlight.current = false;
    }
  };

  const groupError = (group: GroupField, key: string) =>
    (form.formState.errors[group] as Record<string, { message?: string }> | undefined)?.[key]
      ?.message;

  const amountRow = (group: GroupField, key: string, label: string, hint: string) => {
    const value = watched[group]?.[key] ?? '';
    const state = value === '' ? t('Inherit') : value === '0' ? t('Free') : null;
    const error = groupError(group, key);
    return (
      <div className="flex items-center gap-3 py-1.5" key={`${group}.${key}`}>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{label}</div>
          <div className="text-xs text-muted-foreground">{hint}</div>
        </div>
        <div className="w-32">
          <Input
            inputMode="numeric"
            aria-label={label}
            aria-invalid={!!error}
            aria-describedby={`${group}.${key}-state`}
            disabled={pending}
            className={cn('text-right', value === '0' && 'border-amber-500/50')}
            {...form.register(`${group}.${key}` as FieldPath<PriceListFormValues>)}
          />
        </div>
        <div id={`${group}.${key}-state`} className="w-20 text-xs text-muted-foreground">
          {error ? <span className="text-error">{/* i18n-dynamic */ t(error)}</span> : state}
        </div>
      </div>
    );
  };

  const amountGroup = (
    title: string,
    description: string,
    rows: { key: string; label: string; hint: string }[],
    group: GroupField,
  ) => (
    <fieldset className="rounded-xl border border-border bg-panel p-4" key={group}>
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      <p className="mb-2 text-xs text-muted-foreground">{description}</p>
      <div className="divide-y divide-border/60">
        {rows.map((r) => amountRow(group, r.key, r.label, r.hint))}
      </div>
    </fieldset>
  );

  return (
    <>
      <Form {...form}>
        <form noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-5">
          {formError && (
            <Alert variant="error">
              <OctagonXIcon aria-hidden="true" />
              <AlertDescription className="text-error">{formError}</AlertDescription>
            </Alert>
          )}

          <section className="grid gap-4 rounded-xl border border-border bg-panel p-5 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem className="sm:col-span-2">
                  <FormLabel>{t('Name')}</FormLabel>
                  <FormControl>
                    <Input maxLength={200} disabled={pending} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="scope"
              render={({ field }) => (
                <FormItem className="sm:col-span-2">
                  <FormLabel>{t('Scope')}</FormLabel>
                  <div className="flex flex-wrap gap-4">
                    {(['chain', 'cinema'] as const).map((s) => (
                      <label key={s} className="flex items-center gap-2 text-sm">
                        <input
                          type="radio"
                          name={field.name}
                          checked={field.value === s}
                          onChange={() => field.onChange(s)}
                          disabled={pending}
                          className="accent-primary"
                        />
                        {s === 'chain' ? t('Whole chain') : t('One cinema')}
                      </label>
                    ))}
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />

            {watched.scope === 'cinema' && (
              <FormField
                control={form.control}
                name="cinemaId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Cinema')}</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange} disabled={pending}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder={t('Select a cinema')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {cinemaOptions.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            <FormField
              control={form.control}
              name="validFrom"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Valid from')}</FormLabel>
                  <FormControl>
                    <Input type="date" disabled={pending} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="validTo"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Valid to (optional)')}</FormLabel>
                  <FormControl>
                    <Input type="date" disabled={pending} {...field} />
                  </FormControl>
                  <p className="text-xs text-muted-foreground">
                    {t('Leave empty. The list never ends.')}
                  </p>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="active"
              render={({ field }) => (
                <FormItem>
                  <label className="flex items-center gap-2 pt-1 text-sm">
                    <input
                      type="checkbox"
                      checked={field.value}
                      onChange={(e) => field.onChange(e.target.checked)}
                      disabled={pending}
                      className="accent-primary"
                    />
                    {t('Active · takes part in price resolution')}
                  </label>
                  <FormMessage />
                </FormItem>
              )}
            />
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            {seatTypesQuery.isPending ? (
              <Skeleton className="h-40 w-full rounded-xl" />
            ) : seatTypesQuery.isError ? (
              <Alert variant="error">
                <OctagonXIcon aria-hidden="true" />
                <AlertDescription className="flex items-center justify-between gap-3 text-error">
                  <span>{getErrorMessage(seatTypesQuery.error)}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void seatTypesQuery.refetch()}
                  >
                    {t('Try again')}
                  </Button>
                </AlertDescription>
              </Alert>
            ) : (
              amountGroup(
                t('Seat base prices'),
                t(
                  'Amount per seat. Empty inherits the chain list (a chain list has no fallback). 0 means free.',
                ),
                seatRows.map((r) => ({ key: r.code, label: r.label, hint: r.hint })),
                'seatPrices',
              )
            )}
            {amountGroup(
              t('Format surcharges'),
              t('Amount per person. Empty inherits / not charged. 0 means free.'),
              DIMENSIONS.map((d) => ({ key: d, label: d, hint: t('per person') })),
              'dimensionSurcharges',
            )}
            {amountGroup(
              t('Experience surcharges'),
              t('Amount per person. Empty inherits / not charged. 0 means free.'),
              EXPERIENCES.map((x) => ({ key: x, label: x, hint: t('per person') })),
              'experienceSurcharges',
            )}
            {amountGroup(
              t('Weekday surcharges'),
              t(
                'Amount per seat, added once per seat. Empty inherits / not charged. 0 means free.',
              ),
              WEEKDAYS.map((w) => ({
                key: String(w),
                label: /* i18n-dynamic */ t(WEEKDAY_LABELS[w - 1]),
                hint: t('per seat'),
              })),
              'weekdaySurcharges',
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending || (isEdit && !dirty)}>
              {pending && <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />}
              {isEdit ? t('Save changes') : t('Create price list')}
            </Button>
            {isEdit && (
              <Button
                type="button"
                variant="outline"
                className="text-error"
                disabled={pending}
                onClick={() => setDeleteOpen(true)}
              >
                {t('Delete')}
              </Button>
            )}
            {dirty && (
              <>
                <span className="text-sm text-amber-400">{t('Unsaved changes')}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={pending}
                  onClick={() => form.reset(saved.current)}
                >
                  {t('Discard')}
                </Button>
              </>
            )}
          </div>
        </form>
      </Form>

      {isEdit && detail && <PricePreviewPanel detail={detail} dirty={dirty} />}

      {isEdit && detail && deleteOpen && (
        <PriceListDeleteDialog
          open
          priceList={detail}
          onOpenChange={(o) => {
            if (!o) setDeleteOpen(false);
          }}
          onDeleted={() => {
            intentionalNav.current = true;
            navigate('/admin/pricing');
          }}
        />
      )}

      <ConfirmDialog
        open={leaveConfirm}
        onOpenChange={(open) => {
          if (!open) {
            setLeaveConfirm(false);
            blocker.reset?.();
          }
        }}
        variant="destructive"
        title={t('Discard unsaved changes?')}
        description={t('You have unsaved price list changes. Leaving now discards them.')}
        confirmLabel={t('Discard changes')}
        onConfirm={async () => {
          setLeaveConfirm(false);
          blocker.proceed?.();
        }}
      />
    </>
  );
}
