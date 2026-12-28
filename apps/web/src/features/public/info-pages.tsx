import {
  Building2Icon,
  ClockIcon,
  FilmIcon,
  HelpCircleIcon,
  MailIcon,
  PhoneIcon,
  ShieldCheckIcon,
  TicketIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';
import { Container, headerOffset } from '@/components/layout/container';
import { Button } from '@/components/ui/button';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';

const INFO_NAV = [
  { to: '/about', label: tKey('About us') },
  { to: '/terms', label: tKey('Terms of use') },
  { to: '/privacy', label: tKey('Privacy policy') },
  { to: '/support', label: tKey('Support') },
] as const;

function InfoPageShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  const { t } = useTranslation(['public', 'common']);
  const { pathname } = useLocation();

  return (
    <div className={cn(headerOffset, 'pb-16')}>
      <Container className="max-w-4xl space-y-8 py-8 sm:py-10">
        <header className="space-y-4">
          <nav
            aria-label={t('Information pages', { ns: 'public' })}
            className="flex flex-wrap gap-2"
          >
            {INFO_NAV.map((item) => {
              const active = pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                    active
                      ? 'border-primary/50 bg-primary/15 text-primary'
                      : 'border-white/10 bg-surface text-muted-foreground hover:border-white/20 hover:text-foreground',
                  )}
                >
                  {/* i18n-dynamic */}
                  {t(item.label, { ns: 'common' })}
                </Link>
              );
            })}
          </nav>

          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
              {title}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
              {subtitle}
            </p>
          </div>
        </header>

        <div className="space-y-6">{children}</div>
      </Container>
    </div>
  );
}

function InfoCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl border border-white/10 bg-surface p-5 sm:p-6">
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      <div className="space-y-2.5 text-sm leading-relaxed text-body-foreground">{children}</div>
    </section>
  );
}

export function AboutPage() {
  const { t } = useTranslation(['public', 'common']);

  const highlights = [
    {
      icon: FilmIcon,
      title: t('Modern screening formats', { ns: 'public' }),
      body: t(
        'Watch the latest releases in 2D, 3D, and IMAX auditoriums with standard, VIP, and couple seating tailored to each theater.',
        { ns: 'public' },
      ),
    },
    {
      icon: TicketIcon,
      title: t('Fast online booking & QR e-tickets', { ns: 'public' }),
      body: t(
        'Choose seats directly on the interactive room map, add concession combos, pay online via PayOS, and receive QR e-tickets by email.',
        { ns: 'public' },
      ),
    },
    {
      icon: Building2Icon,
      title: t('Flexible for guests and members', { ns: 'public' }),
      body: t(
        'Book as a guest with email OTP lookup or sign in to save your contact details, track booking history, and manage cancellations easily.',
        { ns: 'public' },
      ),
    },
  ];

  return (
    <InfoPageShell
      title={t('About us', { ns: 'common' })}
      subtitle={t(
        'CVA is an online movie ticketing and theater operations platform built for cinema chains in Vietnam.',
        { ns: 'public' },
      )}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        {highlights.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="space-y-2.5 rounded-2xl border border-white/10 bg-surface p-5"
            >
              <div className="inline-flex size-9 items-center justify-center rounded-lg bg-primary/15 text-primary">
                <Icon className="size-5" aria-hidden="true" />
              </div>
              <h2 className="text-base font-semibold text-foreground">{item.title}</h2>
              <p className="text-sm leading-relaxed text-muted-foreground">{item.body}</p>
            </div>
          );
        })}
      </div>

      <InfoCard title={t('Explore CVA today', { ns: 'public' })}>
        <p>
          {t(
            'Browse movies currently playing, filter showtimes by cinema, date, format, and time of day, or locate the nearest CVA theater.',
            { ns: 'public' },
          )}
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Button asChild size="sm">
            <Link to="/movies">{t('Browse movies', { ns: 'public' })}</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/showtimes">{t('View showtimes', { ns: 'public' })}</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/cinemas">{t('Find a cinema', { ns: 'public' })}</Link>
          </Button>
        </div>
      </InfoCard>
    </InfoPageShell>
  );
}

export function TermsPage() {
  const { t } = useTranslation(['public', 'common']);

  return (
    <InfoPageShell
      title={t('Terms of use', { ns: 'common' })}
      subtitle={t(
        'Key rules governing ticket booking, seat holds, online payment, cancellation, and theater entry at CVA.',
        { ns: 'public' },
      )}
    >
      <InfoCard title={t('1. Booking and seat hold rules', { ns: 'public' })}>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            {t(
              'Online orders can be created up to 10 minutes before ticket sales close for a screening.',
              { ns: 'public' },
            )}
          </li>
          <li>
            {t(
              'Selected seats are held for up to 3 minutes while reviewing the bill and 5 minutes to complete payment after confirmation.',
              { ns: 'public' },
            )}
          </li>
          <li>
            {t(
              'Seat selections cannot leave a single isolated empty seat between taken seats or row edges.',
              { ns: 'public' },
            )}
          </li>
          <li>
            {t('Online payment applies to orders with a total up to 10,000,000 VND.', {
              ns: 'public',
            })}
          </li>
        </ul>
      </InfoCard>

      <InfoCard title={t('2. Cancellation and refund policy', { ns: 'public' })}>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            {t(
              'Unpaid orders can be cancelled at any time before payment is completed; held seats are released immediately.',
              { ns: 'public' },
            )}
          </li>
          <li>
            {t(
              'Paid orders can be cancelled within the allowed window before showtime (provided no ticket has been checked in and no concessions have been collected) for an 80% refund.',
              { ns: 'public' },
            )}
          </li>
          <li>
            {t(
              'If a bank transfer arrives after the order has already expired, CVA opens a 100% refund request so staff can return the full amount to your bank account.',
              { ns: 'public' },
            )}
          </li>
        </ul>
      </InfoCard>

      <InfoCard title={t('3. E-tickets and theater check-in', { ns: 'public' })}>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            {t(
              'Present your QR e-ticket (from your email, account history, or booking lookup) at the screening entrance for staff check-in.',
              { ns: 'public' },
            )}
          </li>
          <li>
            {t(
              'Each ticket QR code is valid for one-time entry. Concessions ordered online can be collected at the theater counter within 24 hours before the screening until it ends.',
              { ns: 'public' },
            )}
          </li>
        </ul>
      </InfoCard>
    </InfoPageShell>
  );
}

export function PrivacyPage() {
  const { t } = useTranslation(['public', 'common']);

  return (
    <InfoPageShell
      title={t('Privacy policy', { ns: 'common' })}
      subtitle={t(
        'How CVA collects, uses, and protects your account, booking, and refund information.',
        { ns: 'public' },
      )}
    >
      <InfoCard title={t('1. Information we collect', { ns: 'public' })}>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            {t(
              'Contact details: full name and email address provided during registration or guest checkout to deliver OTP codes and QR e-tickets.',
              { ns: 'public' },
            )}
          </li>
          <li>
            {t(
              'Booking records: selected screenings, seats, concessions, payment status, and check-in history.',
              { ns: 'public' },
            )}
          </li>
          <li>
            {t(
              'Refund account details: bank name, account number, and account holder name only when you submit a refund request.',
              { ns: 'public' },
            )}
          </li>
        </ul>
      </InfoCard>

      <InfoCard title={t('2. Security and session protection', { ns: 'public' })}>
        <div className="flex items-start gap-3">
          <ShieldCheckIcon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
          <ul className="list-disc space-y-1.5 pl-4">
            <li>
              {t(
                'Passwords are stored as salted bcrypt hashes and are never returned in API responses or logs.',
                { ns: 'public' },
              )}
            </li>
            <li>
              {t(
                'Access tokens expire after 15 minutes and stay in memory only; refresh tokens rotate in HttpOnly, SameSite=Strict cookies with reuse detection.',
                { ns: 'public' },
              )}
            </li>
            <li>
              {t(
                'Guest booking lookup requires email OTP verification and masks sensitive personal details.',
                { ns: 'public' },
              )}
            </li>
          </ul>
        </div>
      </InfoCard>

      <InfoCard title={t('3. Your account controls', { ns: 'public' })}>
        <p>
          {t(
            'Signed-in customers can update their profile, change their password, inspect active login sessions, or sign out from all devices at any time in Account Security.',
            { ns: 'public' },
          )}
        </p>
      </InfoCard>
    </InfoPageShell>
  );
}

export function SupportPage() {
  const { t } = useTranslation(['public', 'common']);

  const faqs = [
    {
      q: t('I booked without an account. How do I find my QR tickets?', { ns: 'public' }),
      a: t(
        'Open Booking Lookup, enter the email address used during checkout, verify the OTP code sent to your inbox, and view or resend your QR e-tickets.',
        { ns: 'public' },
      ),
    },
    {
      q: t('My bank transfer succeeded after the timer expired. What happens next?', {
        ns: 'public',
      }),
      a: t(
        'The system automatically records a 100% late-payment refund request and notifies you by email. Submit your receiving bank details on the order page so cinema staff can complete the transfer.',
        { ns: 'public' },
      ),
    },
    {
      q: t('Can I ask for movie recommendations or showtime prices quickly?', { ns: 'public' }),
      a: t(
        'Yes. Click the CVA Assistant button in the bottom-right corner to ask about movies, showtimes, formats, and ticket prices in Vietnamese or English.',
        { ns: 'public' },
      ),
    },
  ];

  return (
    <InfoPageShell
      title={t('Support', { ns: 'common' })}
      subtitle={t(
        'Quick self-service links, frequently asked questions, and contact channels for CVA customers.',
        { ns: 'public' },
      )}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5 rounded-2xl border border-white/10 bg-surface p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <MailIcon className="size-4 text-primary" aria-hidden="true" />
            {t('Support email', { ns: 'public' })}
          </div>
          <p className="font-mono text-sm text-body-foreground">support@cva-cinema.vn</p>
        </div>

        <div className="space-y-1.5 rounded-2xl border border-white/10 bg-surface p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <PhoneIcon className="size-4 text-primary" aria-hidden="true" />
            {t('Hotline', { ns: 'public' })}
          </div>
          <p className="font-mono text-sm text-body-foreground">1900 6017</p>
        </div>

        <div className="space-y-1.5 rounded-2xl border border-white/10 bg-surface p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <ClockIcon className="size-4 text-primary" aria-hidden="true" />
            {t('Support hours', { ns: 'public' })}
          </div>
          <p className="text-sm text-body-foreground">
            {t('08:00 – 22:00 daily (Vietnam time)', { ns: 'public' })}
          </p>
        </div>
      </div>

      <InfoCard title={t('Quick self-service', { ns: 'public' })}>
        <div className="flex flex-wrap gap-3 pt-1">
          <Button asChild size="sm">
            <Link to="/bookings/lookup">{t('Look up booking', { ns: 'public' })}</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/forgot-password">{t('Reset password', { ns: 'public' })}</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/terms">{t('Cancellation & refund rules', { ns: 'public' })}</Link>
          </Button>
        </div>
      </InfoCard>

      <InfoCard title={t('Frequently asked questions', { ns: 'public' })}>
        <div className="divide-y divide-white/10">
          {faqs.map((item) => (
            <div key={item.q} className="space-y-1.5 py-3.5 first:pt-0 last:pb-0">
              <h3 className="flex items-start gap-2 text-sm font-semibold text-foreground">
                <HelpCircleIcon
                  className="mt-0.5 size-4 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <span>{item.q}</span>
              </h3>
              <p className="pl-6 text-sm text-muted-foreground">{item.a}</p>
            </div>
          ))}
        </div>
      </InfoCard>
    </InfoPageShell>
  );
}
