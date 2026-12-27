import { useTranslation } from 'react-i18next';
import { getAppLanguage, setAppLanguage, tKey, type AppLanguage } from '@/i18n';
import { cn } from '@/lib/cn';

const LANGUAGE_OPTIONS: readonly { code: AppLanguage; label: string; ariaLabel: string }[] = [
  { code: 'vi', label: 'VI', ariaLabel: tKey('Switch to Vietnamese', 'common') },
  { code: 'en', label: 'EN', ariaLabel: tKey('Switch to English', 'common') },
];

type LanguageSwitcherProps = {
  className?: string;
};

/** Compact VI / EN toggle shared across customer, admin and staff headers. */
export function LanguageSwitcher({ className }: LanguageSwitcherProps) {
  const { t, i18n } = useTranslation('common');
  const current: AppLanguage =
    i18n.resolvedLanguage === 'en' || i18n.language === 'en' ? 'en' : getAppLanguage();

  return (
    <div
      role="group"
      aria-label={t('Language')}
      className={cn(
        'inline-flex shrink-0 items-center rounded-full border border-white/15 bg-white/5 p-0.5',
        className,
      )}
    >
      {LANGUAGE_OPTIONS.map((option) => {
        const active = current === option.code;
        return (
          <button
            key={option.code}
            type="button"
            aria-pressed={active}
            aria-label={t(option.ariaLabel)}
            onClick={() => {
              if (!active) void setAppLanguage(option.code);
            }}
            className={cn(
              'rounded-full px-2 py-1 text-[11px] leading-none font-bold tracking-wide transition-colors focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none',
              active
                ? 'bg-primary text-primary-foreground'
                : 'text-soft-foreground hover:text-white',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
