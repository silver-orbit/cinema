import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import logoUrl from '@/assets/logo.svg';
import { Container } from '@/components/layout/container';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';

const footerLinks = [
  { to: '/about', label: tKey('About us') },
  { to: '/terms', label: tKey('Terms of use') },
  { to: '/privacy', label: tKey('Privacy policy') },
  { to: '/support', label: tKey('Support') },
] as const;

export function SiteFooter() {
  const { t } = useTranslation();

  return (
    <footer className="border-t border-white/10 bg-linear-to-r from-footer-start to-footer-end">
      <Container className="flex flex-col items-start gap-4 py-10 md:flex-wrap lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-2">
          <img src={logoUrl} alt="" width="39.2" height="28" className="h-7 w-auto" />
          <span className="text-sm font-bold text-foreground">CVA</span>
        </div>
        <nav aria-label={t('Footer')}>
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-body-foreground">
            {footerLinks.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  className={({ isActive }) =>
                    cn(
                      'rounded-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70',
                      isActive ? 'font-semibold text-primary' : 'hover:text-foreground',
                    )
                  }
                >
                  {/* i18n-dynamic */}
                  {t(item.label)}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <p className="text-xs text-body-foreground">
          {t('© {{year}} CVA. All rights reserved.', { year: new Date().getFullYear() })}
        </p>
      </Container>
    </footer>
  );
}
