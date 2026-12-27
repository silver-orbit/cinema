import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { BookingContact } from '@/features/booking/booking.state';

export type ContactErrors = { name?: string; email?: string };

export function ContactForm({
  value,
  errors,
  disabled,
  onChange,
}: {
  value: BookingContact;
  /** Translation keys, so the text follows the language on screen. */
  errors: ContactErrors;
  disabled: boolean;
  onChange: (value: BookingContact) => void;
}) {
  const { t } = useTranslation('booking');
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label htmlFor="contact-name">{t('Full name')}</Label>
        <Input
          id="contact-name"
          autoComplete="name"
          value={value.name}
          disabled={disabled}
          aria-invalid={Boolean(errors.name)}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
        />
        {/* i18n-dynamic */}
        {errors.name && <p className="text-xs text-destructive">{t(errors.name)}</p>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="contact-email">{t('Email')}</Label>
        <Input
          id="contact-email"
          type="email"
          autoComplete="email"
          value={value.email}
          disabled={disabled}
          aria-invalid={Boolean(errors.email)}
          onChange={(e) => onChange({ ...value, email: e.target.value })}
        />
        {/* i18n-dynamic */}
        {errors.email && <p className="text-xs text-destructive">{t(errors.email)}</p>}
      </div>
    </div>
  );
}
