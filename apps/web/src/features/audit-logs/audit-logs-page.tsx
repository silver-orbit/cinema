import { keepPreviousData } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { EyeIcon, RotateCcwIcon, SearchIcon } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { useListAuditLogs } from '@/api/generated/endpoints/audit-logs/audit-logs';
import type { AuditLog, ListAuditLogsAction, ListAuditLogsTargetType } from '@/api/generated/model';
import { DataTable } from '@/components/data-table/data-table';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AuditActionBadge } from '@/features/audit-logs/audit-log-badge';
import { AuditLogDetailSheet } from '@/features/audit-logs/audit-log-detail-sheet';
import {
  actionsForTargetType,
  AUDIT_TARGET_TYPES,
  getAuditTargetIdentifier,
  isInvertedDateRange,
  isKeyTargetType,
  PAGE_SIZE,
  parseAuditLogsParams,
  serializeAuditLogsParams,
  TARGET_TYPE_LABELS,
  toListAuditLogsParams,
  validateAuditLogsDraft,
  type AuditLogsFilterDraft,
  type AuditLogsFilterErrors,
  type AuditLogsQuery,
} from '@/features/audit-logs/audit-logs.search';
import { formatDateTime } from '@/lib/format';

const ALL = '__all__';

function draftFromQuery(query: AuditLogsQuery): AuditLogsFilterDraft {
  return {
    actorId: query.actorId ?? '',
    action: query.action ?? ALL,
    targetType: query.targetType ?? ALL,
    targetId: query.targetId ?? '',
    from: query.from ?? '',
    to: query.to ?? '',
  };
}

export function AuditLogsPage() {
  const { t } = useTranslation('admin');
  const [searchParams, setSearchParams] = useSearchParams();
  const paramsKey = searchParams.toString();
  const query = useMemo(() => parseAuditLogsParams(searchParams), [searchParams]);
  const apiParams = useMemo(() => toListAuditLogsParams(query), [query]);
  const urlDateRangeInverted = isInvertedDateRange(query.from, query.to);

  // Derived draft keyed on URL search string: syncs cleanly on Back/Forward without useEffect.
  const [draftState, setDraftState] = useState<{ key: string; draft: AuditLogsFilterDraft }>(
    () => ({
      key: paramsKey,
      draft: draftFromQuery(query),
    }),
  );
  const draft = draftState.key === paramsKey ? draftState.draft : draftFromQuery(query);

  const [submittedErrors, setSubmittedErrors] = useState<{
    key: string;
    errors: AuditLogsFilterErrors;
  }>({ key: paramsKey, errors: {} });
  const activeSubmittedErrors = submittedErrors.key === paramsKey ? submittedErrors.errors : {};

  // Live date-range validation so inverted dates are flagged immediately as well as on submit.
  const liveDateError = isInvertedDateRange(draft.from.trim(), draft.to.trim())
    ? t('Start date cannot be after end date.')
    : undefined;
  const fieldErrors: AuditLogsFilterErrors = {
    actorId: activeSubmittedErrors.actorId,
    targetId: activeSubmittedErrors.targetId,
    dateRange: liveDateError ?? activeSubmittedErrors.dateRange,
  };

  const [selectedLog, setSelectedLog] = useState<AuditLog | undefined>(undefined);

  const setDraft = (updater: (prev: AuditLogsFilterDraft) => AuditLogsFilterDraft) => {
    const next = updater(draft);
    setDraftState({ key: paramsKey, draft: next });
    setSubmittedErrors({ key: paramsKey, errors: {} });
  };

  const commitQuery = (nextQuery: AuditLogsQuery, replace = false) => {
    const nextParams = serializeAuditLogsParams(nextQuery);
    const nextKey = nextParams.toString();
    setDraftState({ key: nextKey, draft: draftFromQuery(nextQuery) });
    setSubmittedErrors({ key: nextKey, errors: {} });
    setSearchParams(nextParams, { replace: replace || nextKey === paramsKey });
  };

  const listQuery = useListAuditLogs(apiParams, {
    query: {
      enabled: !urlDateRangeInverted,
      placeholderData: keepPreviousData,
    },
  });
  const page = listQuery.data;

  // Replace an out-of-range page (e.g. direct URL ?page=99) with the last valid page.
  useEffect(() => {
    if (
      !urlDateRangeInverted &&
      !listQuery.isPlaceholderData &&
      page !== undefined &&
      query.page > Math.max(1, page.meta.totalPages)
    ) {
      setSearchParams(
        serializeAuditLogsParams({ ...query, page: Math.max(1, page.meta.totalPages) }),
        { replace: true },
      );
    }
  }, [urlDateRangeInverted, listQuery.isPlaceholderData, page, query, setSearchParams]);

  const availableActions = useMemo(
    () => actionsForTargetType(draft.targetType === ALL ? undefined : draft.targetType),
    [draft.targetType],
  );
  const isDraftKeyTarget = isKeyTargetType(draft.targetType);

  const hasFilters = Boolean(
    query.actorId || query.action || query.targetType || query.targetId || query.from || query.to,
  );
  const hasDraftValues = Boolean(
    draft.actorId.trim() ||
    draft.action !== ALL ||
    draft.targetType !== ALL ||
    draft.targetId.trim() ||
    draft.from ||
    draft.to,
  );

  const handleApplyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const errors = validateAuditLogsDraft(draft);
    if (Object.keys(errors).length > 0) {
      setSubmittedErrors({ key: paramsKey, errors });
      return;
    }

    const nextQuery: AuditLogsQuery = {
      page: 1,
      actorId: draft.actorId.trim() || undefined,
      action: draft.action === ALL ? undefined : (draft.action as ListAuditLogsAction),
      targetType:
        draft.targetType === ALL ? undefined : (draft.targetType as ListAuditLogsTargetType),
      targetId: draft.targetId.trim() || undefined,
      from: draft.from.trim() || undefined,
      to: draft.to.trim() || undefined,
    };
    commitQuery(nextQuery);
  };

  const handleClearFilters = () => {
    commitQuery({ page: 1 });
  };

  const handleFilterByActor = (actorId: string) => {
    setSelectedLog(undefined);
    commitQuery({ ...query, actorId, page: 1 });
  };

  const handleFilterByTargetId = (targetId: string) => {
    setSelectedLog(undefined);
    commitQuery({ ...query, targetId, page: 1 });
  };

  const columns = useMemo<ColumnDef<AuditLog>[]>(
    () => [
      {
        accessorKey: 'createdAt',
        header: t('Time (ICT)'),
        enableSorting: false,
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-soft-foreground">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: 'actor',
        header: t('Actor'),
        enableSorting: false,
        cell: ({ row }) => (
          <div className="min-w-0 max-w-32 lg:max-w-48">
            <p className="truncate font-medium text-foreground">{row.original.actor.fullName}</p>
            <p className="truncate text-xs text-muted-foreground">{row.original.actor.email}</p>
          </div>
        ),
      },
      {
        accessorKey: 'action',
        header: t('Action'),
        enableSorting: false,
        cell: ({ row }) => <AuditActionBadge action={row.original.action} />,
      },
      {
        id: 'resource',
        header: t('Resource'),
        enableSorting: false,
        cell: ({ row }) => {
          const target = getAuditTargetIdentifier(row.original);
          return (
            <div className="min-w-0 max-w-32 lg:max-w-52">
              <p className="text-xs font-medium text-foreground">
                {/* i18n-dynamic */ t(TARGET_TYPE_LABELS[row.original.targetType])}
              </p>
              <p
                className="truncate font-mono text-xs text-muted-foreground"
                title={target.value ?? undefined}
              >
                {target.value ?? '—'}
              </p>
            </div>
          );
        },
      },
      {
        id: 'details',
        header: () => <span className="sr-only">{t('Details')}</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="px-2.5"
              aria-label={t('View details for {{action}} at {{createdAt}}', {
                action: row.original.action,
                createdAt: formatDateTime(row.original.createdAt),
              })}
              onClick={() => setSelectedLog(row.original)}
            >
              <EyeIcon className="size-4" aria-hidden="true" />
              <span className="hidden lg:inline">{t('Details')}</span>
            </Button>
          </div>
        ),
      },
    ],
    [setSelectedLog, t],
  );

  const totalCount = page?.meta.total;

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold tracking-tight">{t('Audit logs')}</h1>
          {totalCount !== undefined && !urlDateRangeInverted && !listQuery.error && (
            <p className="rounded-lg border border-border bg-panel px-3 py-1.5 text-xs font-medium tabular-nums text-muted-foreground">
              {t('{{count}} entry', { count: totalCount })}
            </p>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {t(
            'Read-only record of employee actions, newest first. All timestamps are shown in Vietnam time (UTC+7).',
          )}
        </p>
      </div>

      <form
        noValidate
        onSubmit={handleApplyFilters}
        aria-label={t('Filter audit logs')}
        className="space-y-4 rounded-xl border border-border bg-panel p-4"
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <div className="grid gap-1.5">
            <Label htmlFor="audit-target-type" className="text-xs">
              {t('Resource type')}
            </Label>
            <Select
              value={draft.targetType}
              onValueChange={(value) => {
                setDraft((prev) => {
                  const keepAction =
                    value === ALL || prev.action === ALL || prev.action.startsWith(`${value}.`);
                  return {
                    ...prev,
                    targetType: value,
                    action: keepAction ? prev.action : ALL,
                  };
                });
              }}
            >
              <SelectTrigger id="audit-target-type" className="h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('All resources')}</SelectItem>
                {AUDIT_TARGET_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {/* i18n-dynamic */ t(TARGET_TYPE_LABELS[type])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="audit-action" className="text-xs">
              {t('Action')}
            </Label>
            <Select
              value={draft.action}
              onValueChange={(value) => setDraft((prev) => ({ ...prev, action: value }))}
            >
              <SelectTrigger id="audit-action" className="h-11">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('All actions')}</SelectItem>
                {availableActions.map((action) => (
                  <SelectItem key={action} value={action}>
                    {action}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="audit-actor-id" className="text-xs">
              {t('Actor ID (UUID)')}
            </Label>
            <Input
              id="audit-actor-id"
              placeholder={t('Actor UUID')}
              value={draft.actorId}
              aria-invalid={fieldErrors.actorId ? true : undefined}
              aria-describedby={fieldErrors.actorId ? 'audit-actor-id-error' : undefined}
              onChange={(e) => setDraft((prev) => ({ ...prev, actorId: e.target.value }))}
            />
            {fieldErrors.actorId && (
              <p id="audit-actor-id-error" role="alert" className="text-xs text-error">
                {/* i18n-dynamic */ t(fieldErrors.actorId)}
              </p>
            )}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="audit-target-id" className="text-xs">
              {t('Target ID (UUID)')}
            </Label>
            <Input
              id="audit-target-id"
              placeholder={t('Target UUID')}
              value={draft.targetId}
              aria-invalid={fieldErrors.targetId ? true : undefined}
              aria-describedby={
                fieldErrors.targetId
                  ? 'audit-target-id-error'
                  : isDraftKeyTarget
                    ? 'audit-target-id-hint'
                    : undefined
              }
              onChange={(e) => setDraft((prev) => ({ ...prev, targetId: e.target.value }))}
            />
            {fieldErrors.targetId ? (
              <p id="audit-target-id-error" role="alert" className="text-xs text-error">
                {/* i18n-dynamic */ t(fieldErrors.targetId)}
              </p>
            ) : (
              isDraftKeyTarget && (
                <p id="audit-target-id-hint" className="text-xs text-muted-foreground">
                  {t(
                    'Seat types, cinema combos and cinema concessions use target keys; Target ID only filters UUID resources.',
                  )}
                </p>
              )
            )}
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="audit-from-date" className="text-xs">
              {t('From date (UTC+7)')}
            </Label>
            <Input
              id="audit-from-date"
              type="date"
              value={draft.from}
              className="scheme-dark"
              aria-invalid={fieldErrors.dateRange ? true : undefined}
              aria-describedby={fieldErrors.dateRange ? 'audit-date-range-error' : undefined}
              onChange={(e) => setDraft((prev) => ({ ...prev, from: e.target.value }))}
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="audit-to-date" className="text-xs">
              {t('To date (UTC+7)')}
            </Label>
            <Input
              id="audit-to-date"
              type="date"
              value={draft.to}
              className="scheme-dark"
              aria-invalid={fieldErrors.dateRange ? true : undefined}
              aria-describedby={fieldErrors.dateRange ? 'audit-date-range-error' : undefined}
              onChange={(e) => setDraft((prev) => ({ ...prev, to: e.target.value }))}
            />
          </div>
        </div>

        {fieldErrors.dateRange && (
          <p id="audit-date-range-error" role="alert" className="text-xs text-error">
            {/* i18n-dynamic */ t(fieldErrors.dateRange)}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button type="submit" size="sm" disabled={Boolean(liveDateError)}>
            <SearchIcon className="size-4" aria-hidden="true" />
            {t('Apply filters')}
          </Button>
          {(hasFilters || hasDraftValues) && (
            <Button type="button" variant="ghost" size="sm" onClick={handleClearFilters}>
              <RotateCcwIcon className="size-4" aria-hidden="true" />
              {t('Clear filters')}
            </Button>
          )}
        </div>
      </form>

      {urlDateRangeInverted ? (
        <Alert variant="error">
          <AlertDescription>
            {t(
              'The date range in the URL is invalid because the start date is after the end date. Adjust the dates above and apply filters to load audit logs.',
            )}
          </AlertDescription>
        </Alert>
      ) : (
        <DataTable
          columns={columns}
          data={page?.data}
          label={t('Audit logs')}
          isLoading={listQuery.isLoading}
          error={listQuery.error}
          onRetry={() => void listQuery.refetch()}
          emptyMessage={
            hasFilters ? t('No audit logs match your filters.') : t('No audit logs recorded yet.')
          }
          pagination={{ pageIndex: query.page - 1, pageSize: PAGE_SIZE }}
          onPaginationChange={(next) => commitQuery({ ...query, page: next.pageIndex + 1 })}
          rowCount={page?.meta.total ?? 0}
          getRowId={(row) => row.id}
        />
      )}

      <AuditLogDetailSheet
        log={selectedLog}
        onOpenChange={(open) => {
          if (!open) setSelectedLog(undefined);
        }}
        onFilterByActor={handleFilterByActor}
        onFilterByTargetId={handleFilterByTargetId}
      />
    </div>
  );
}
