import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type DateRangeFilterProps = {
  idPrefix: string;
  from: string;
  to: string;
  /** Called with the newly picked bound; the parent validates the pair. */
  onChange: (next: { from?: string; to?: string }) => void;
  /** Shown when the entered range was adjusted (order or length). */
  clampedHint?: string | null;
  /** Shown when the range is invalid; the caller must not query. */
  invalidHint?: string | null;
};

/** From/to business-date inputs shared by admin list and report pages. */
export function DateRangeFilter({
  idPrefix,
  from,
  to,
  onChange,
  clampedHint,
  invalidHint,
}: DateRangeFilterProps) {
  const { t } = useTranslation('admin');
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor={`${idPrefix}-from`} className="text-xs">
          {t('From')}
        </Label>
        <Input
          id={`${idPrefix}-from`}
          type="date"
          value={from}
          onChange={(e) => e.target.value && onChange({ from: e.target.value })}
          className="w-40"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${idPrefix}-to`} className="text-xs">
          {t('To')}
        </Label>
        <Input
          id={`${idPrefix}-to`}
          type="date"
          value={to}
          onChange={(e) => e.target.value && onChange({ to: e.target.value })}
          className="w-40"
        />
      </div>
      {invalidHint ? (
        <p role="alert" className="pb-2 text-xs text-destructive">
          {invalidHint}
        </p>
      ) : clampedHint ? (
        <p className="pb-2 text-xs text-muted-foreground">{clampedHint}</p>
      ) : null}
    </div>
  );
}
