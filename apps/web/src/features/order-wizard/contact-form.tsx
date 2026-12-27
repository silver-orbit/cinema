import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { BookingContact } from '@/features/booking/booking.state';

export function ContactForm({
  value,
  errors,
  disabled,
  onChange,
}: {
  value: BookingContact;
  errors: { name?: string; email?: string };
  disabled: boolean;
  onChange: (value: BookingContact) => void;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label htmlFor="contact-name">Full name</Label>
        <Input
          id="contact-name"
          autoComplete="name"
          value={value.name}
          disabled={disabled}
          aria-invalid={Boolean(errors.name)}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
        />
        {errors.name && <p className="text-xs text-destructive">{errors.name}</p>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="contact-email">Email</Label>
        <Input
          id="contact-email"
          type="email"
          autoComplete="email"
          value={value.email}
          disabled={disabled}
          aria-invalid={Boolean(errors.email)}
          onChange={(e) => onChange({ ...value, email: e.target.value })}
        />
        {errors.email && <p className="text-xs text-destructive">{errors.email}</p>}
      </div>
    </div>
  );
}
