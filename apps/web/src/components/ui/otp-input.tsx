import { useRef, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { sanitizeOtp } from '@/lib/otp';

type OtpInputProps = {
  value: string;
  onChange: (value: string) => void;
  length?: number;
  onComplete?: (value: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
  'aria-invalid'?: ComponentProps<'input'>['aria-invalid'];
  'aria-label'?: string;
  digitLabel?: string;
  id?: string;
};

export function OtpInput({
  value,
  onChange,
  length = 6,
  onComplete,
  disabled,
  autoFocus,
  className,
  'aria-invalid': ariaInvalid,
  'aria-label': ariaLabel,
  digitLabel,
  id,
}: OtpInputProps) {
  const { t } = useTranslation();
  const resolvedAriaLabel = ariaLabel ?? t('Verification code');
  const resolvedDigitLabel = digitLabel ?? t('Digit');
  const boxesRef = useRef<Array<HTMLInputElement | null>>([]);

  const focusBox = (index: number) => {
    const target = boxesRef.current[Math.min(Math.max(index, 0), length - 1)];
    target?.focus();
    target?.select();
  };

  const commit = (next: string) => {
    onChange(next);
    if (next.length === length) onComplete?.(next);
  };

  // Never leave holes: writes land at most on the first empty box.
  const handleChange = (boxIndex: number, raw: string) => {
    const digit = sanitizeOtp(raw, 1);
    if (!digit) return;
    const index = Math.min(boxIndex, value.length);
    commit(value.slice(0, index) + digit + value.slice(index + 1));
    if (index < length - 1) focusBox(index + 1);
  };

  const handlePaste = (boxIndex: number, event: React.ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    const pasted = sanitizeOtp(event.clipboardData.getData('text'), length);
    if (!pasted) return;
    const index = Math.min(boxIndex, value.length);
    const next = (value.slice(0, index) + pasted + value.slice(index + pasted.length)).slice(
      0,
      length,
    );
    commit(next);
    focusBox(index + pasted.length);
  };

  const handleKeyDown = (index: number, event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace') {
      event.preventDefault();
      if (value[index]) {
        const chars = value.split('');
        chars.splice(index, 1);
        commit(chars.join(''));
      } else if (index > 0) {
        const chars = value.split('');
        chars.splice(index - 1, 1);
        commit(chars.join(''));
        focusBox(index - 1);
      }
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      focusBox(index - 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      focusBox(index + 1);
    }
  };

  return (
    <div role="group" aria-label={resolvedAriaLabel} className={cn('flex gap-2', className)}>
      {Array.from({ length }, (_, i) => (
        <input
          key={i}
          ref={(el) => {
            boxesRef.current[i] = el;
          }}
          id={i === 0 ? id : undefined}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={1}
          aria-label={`${resolvedDigitLabel} ${i + 1}`}
          aria-invalid={ariaInvalid}
          value={value[i] ?? ''}
          disabled={disabled}
          autoFocus={autoFocus && i === 0}
          onChange={(e) => handleChange(i, e.target.value)}
          onPaste={(e) => handlePaste(i, e)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          onFocus={(e) => e.target.select()}
          className="size-12 rounded-lg border border-input bg-surface-2 text-center text-lg font-bold text-foreground transition-colors disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-error"
        />
      ))}
    </div>
  );
}
