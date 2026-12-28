import { useTranslation } from 'react-i18next';
import type { CinemaAdmin } from '@/api/generated/model';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export const ALL_CINEMAS = 'all';

type CinemaFilterProps = {
  id: string;
  /** Selected cinema id, or undefined for "All cinemas". */
  value: string | undefined;
  cinemas: CinemaAdmin[];
  onChange: (cinemaId: string | undefined) => void;
  /** Managers are locked to their cinema, so the select is shown disabled. */
  locked?: boolean;
};

/** Cinema select shared by admin list and report pages. */
export function CinemaFilter({ id, value, cinemas, onChange, locked }: CinemaFilterProps) {
  const { t } = useTranslation('admin');
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-xs">
        {t('Cinema')}
      </Label>
      <Select
        value={value ?? ALL_CINEMAS}
        onValueChange={(v) => onChange(v === ALL_CINEMAS ? undefined : v)}
        disabled={locked}
      >
        <SelectTrigger id={id} className="w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {!locked && <SelectItem value={ALL_CINEMAS}>{t('All cinemas')}</SelectItem>}
          {cinemas.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
