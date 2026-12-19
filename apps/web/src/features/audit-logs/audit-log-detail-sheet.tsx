import { FilterIcon } from 'lucide-react';
import type { AuditLog } from '@/api/generated/model';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { AuditActionBadge } from '@/features/audit-logs/audit-log-badge';
import {
  formatAuditValue,
  getAuditTargetIdentifier,
  TARGET_TYPE_LABELS,
} from '@/features/audit-logs/audit-logs.search';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';

type AuditLogDetailSheetProps = {
  log: AuditLog | undefined;
  onOpenChange: (open: boolean) => void;
  onFilterByActor?: (actorId: string) => void;
  onFilterByTargetId?: (targetId: string) => void;
};

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-border py-2.5 last:border-b-0 sm:grid-cols-[8.5rem_1fr] sm:items-start sm:gap-3">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm text-foreground">{children}</dd>
    </div>
  );
}

function ChangeValueBox({ label, value }: { label: string; value: unknown }) {
  const formatted = formatAuditValue(value);
  return (
    <div className="min-w-0 rounded-lg border border-border bg-surface p-3">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <pre
        className={cn(
          'mt-1.5 font-mono text-xs whitespace-pre-wrap break-words',
          formatted.isNullish ? 'italic text-muted-foreground' : 'text-soft-foreground',
        )}
      >
        {formatted.text}
      </pre>
    </div>
  );
}

export function AuditLogDetailSheet({
  log,
  onOpenChange,
  onFilterByActor,
  onFilterByTargetId,
}: AuditLogDetailSheetProps) {
  const target = log ? getAuditTargetIdentifier(log) : undefined;
  const changeEntries = log?.changes ? Object.entries(log.changes) : [];

  return (
    <Sheet open={log !== undefined} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        closeLabel="Close details"
        className="w-full gap-0 p-0 sm:max-w-xl"
      >
        {log && (
          <>
            <SheetHeader className="border-b border-border px-6 py-4 pr-12">
              <div className="flex flex-wrap items-center gap-2">
                <SheetTitle className="text-lg">Audit log details</SheetTitle>
                <AuditActionBadge action={log.action} />
              </div>
              <SheetDescription className="tabular-nums">
                {formatDateTime(log.createdAt)} (Vietnam time, UTC+7)
              </SheetDescription>
            </SheetHeader>

            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-4">
              <section aria-labelledby="audit-detail-metadata">
                <h2
                  id="audit-detail-metadata"
                  className="text-xs font-semibold tracking-wider text-muted-foreground uppercase"
                >
                  Metadata
                </h2>
                <dl className="mt-2 rounded-xl border border-border bg-surface px-4">
                  <DetailRow label="Actor">
                    <div className="space-y-1">
                      <p className="font-medium break-words text-foreground">
                        {log.actor.fullName}
                      </p>
                      <p className="text-xs break-all text-muted-foreground">{log.actor.email}</p>
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <code className="font-mono text-xs break-all text-subtle-foreground">
                          {log.actor.id}
                        </code>
                        {onFilterByActor && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() => onFilterByActor(log.actor.id)}
                          >
                            <FilterIcon className="size-3.5" aria-hidden="true" />
                            Filter actor
                          </Button>
                        )}
                      </div>
                    </div>
                  </DetailRow>

                  <DetailRow label="Resource type">
                    <span className="font-medium">{TARGET_TYPE_LABELS[log.targetType]}</span>{' '}
                    <code className="font-mono text-xs text-muted-foreground">
                      ({log.targetType})
                    </code>
                  </DetailRow>

                  <DetailRow label={target?.kind === 'key' ? 'Target key' : 'Target ID'}>
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="font-mono text-xs break-all text-soft-foreground">
                        {target?.value ?? '—'}
                      </code>
                      {target?.kind === 'id' && target.value && onFilterByTargetId && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          onClick={() => onFilterByTargetId(target.value!)}
                        >
                          <FilterIcon className="size-3.5" aria-hidden="true" />
                          Filter target
                        </Button>
                      )}
                    </div>
                  </DetailRow>

                  <DetailRow label="Cinema ID">
                    {log.cinemaId ? (
                      <code className="font-mono text-xs break-all text-soft-foreground">
                        {log.cinemaId}
                      </code>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </DetailRow>

                  <DetailRow label="Reason">
                    {log.reason !== null && log.reason !== '' ? (
                      <p className="whitespace-pre-wrap break-words text-body-foreground">
                        {log.reason}
                      </p>
                    ) : (
                      <span className="text-muted-foreground">No reason provided</span>
                    )}
                  </DetailRow>

                  <DetailRow label="Request ID">
                    {log.requestId ? (
                      <code className="font-mono text-xs break-all text-soft-foreground">
                        {log.requestId}
                      </code>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </DetailRow>

                  <DetailRow label="IP address">
                    {log.ipAddress ? (
                      <code className="font-mono text-xs break-all text-soft-foreground">
                        {log.ipAddress}
                      </code>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </DetailRow>

                  <DetailRow label="Log ID">
                    <code className="font-mono text-xs break-all text-subtle-foreground">
                      {log.id}
                    </code>
                  </DetailRow>
                </dl>
              </section>

              <section aria-labelledby="audit-detail-changes">
                <div className="flex items-center justify-between gap-2">
                  <h2
                    id="audit-detail-changes"
                    className="text-xs font-semibold tracking-wider text-muted-foreground uppercase"
                  >
                    Changes
                  </h2>
                  <span className="text-xs text-muted-foreground">
                    {changeEntries.length === 0
                      ? 'None'
                      : `${changeEntries.length} ${changeEntries.length === 1 ? 'field' : 'fields'}`}
                  </span>
                </div>

                {changeEntries.length === 0 ? (
                  <p className="mt-2 rounded-xl border border-border bg-surface px-4 py-4 text-sm text-muted-foreground">
                    No field changes recorded for this action.
                  </p>
                ) : (
                  <div className="mt-2 space-y-3">
                    {changeEntries.map(([field, pair]) => (
                      <div
                        key={field}
                        className="rounded-xl border border-border bg-surface-2/40 p-3.5"
                      >
                        <p className="font-mono text-xs font-semibold break-all text-foreground">
                          {field}
                        </p>
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          <ChangeValueBox label="Before" value={pair?.[0]} />
                          <ChangeValueBox label="After" value={pair?.[1]} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
