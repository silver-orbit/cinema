import {
  Building2Icon,
  ClockIcon,
  FilmIcon,
  HelpCircleIcon,
  MailIcon,
  ShieldCheckIcon,
  TicketIcon,
} from 'lucide-react';
import {
  BILL_HOLD_MINUTES,
  CANCELLATION_TIERS,
  MAX_ORDER_PORTIONS,
  MAX_ORDER_SEATS,
  MAX_ORDER_TOTAL_VND,
  PAYMENT_WINDOW_MINUTES,
} from '@repo/contracts';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Container, headerOffset } from '@/components/layout/container';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';

function InfoPageShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <div className={cn(headerOffset, 'pb-16')}>
      <Container className="max-w-4xl space-y-8 py-8 sm:py-10">
        <header>
          <h1 className="font-display text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            {title}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            {subtitle}
          </p>
        </header>

        <div className="space-y-6">{children}</div>
      </Container>
    </div>
  );
}

function InfoCard({
  title,
  icon,
  children,
}: {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3 rounded-2xl border border-white/10 bg-surface p-5 sm:p-6">
      <h2 className="inline-flex items-center gap-2 text-lg font-semibold text-foreground">
        <span>{title}</span>
        {icon}
      </h2>
      <div className="space-y-2.5 text-sm leading-relaxed text-body-foreground">{children}</div>
    </section>
  );
}

function BulletList({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

export function AboutPage() {
  const { t } = useTranslation('public');
  const highlights = [
    {
      icon: FilmIcon,
      title: t('Modern screening formats'),
      body: t(
        'Watch the latest releases in 2D, 3D, and IMAX auditoriums with standard, VIP, and couple seating tailored to each theater.',
      ),
    },
    {
      icon: TicketIcon,
      title: t('Fast online booking & QR e-tickets'),
      body: t(
        'Pick your exact seats on the room map, add popcorn and drinks, pay online, and receive your QR tickets by email.',
      ),
    },
    {
      icon: Building2Icon,
      title: t('Flexible for guests and members'),
      body: t(
        'Book with just a name and an email, or sign in to keep every booking in one place and chat with the CVA Assistant.',
      ),
    },
  ];
  return (
    <InfoPageShell
      title={t('About us', { ns: 'common' })}
      subtitle={t(
        'CVA is a cinema chain in Vietnam. We want a night at the movies to feel easy, from choosing a film to the moment the lights go down.',
      )}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        {highlights.map(({ icon: Icon, title, body }) => (
          <div
            key={title}
            className="space-y-2.5 rounded-2xl border border-white/10 bg-surface p-5"
          >
            <div className="inline-flex size-9 items-center justify-center rounded-lg bg-primary/15 text-primary">
              <Icon className="size-5" aria-hidden="true" />
            </div>
            <h2 className="text-base font-semibold text-foreground">{title}</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
          </div>
        ))}
      </div>
      <InfoCard title={t('Your movie night with CVA')}>
        <BulletList
          items={[
            t(
              'Find a movie that fits your mood, then compare screenings by cinema, day, format, and time.',
            ),
            t('Choose your seats on the real room map and see which ones are still free.'),
            t('Add popcorn and drinks in advance and collect them at the counter.'),
            t(
              'Pay online, open the QR ticket on your phone, and walk straight to the screening room.',
            ),
          ]}
        />
      </InfoCard>
      <InfoCard title={t('What we care about')}>
        <BulletList
          items={[
            t(
              'Clear from the start: the total price, the cancellation deadline, and the refund amount are shown before you pay.',
            ),
            t(
              'No forced sign-up: guests can book, find, and cancel their tickets with an email address.',
            ),
            t(
              'Help when you need it: the CVA Assistant suggests movies and answers questions in Vietnamese and English.',
            ),
          ]}
        />
      </InfoCard>
      <InfoCard title={t('Explore CVA today')}>
        <p>{t('See what is playing, plan the weekend, or find the CVA cinema in your city.')}</p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Button asChild size="sm">
            <Link to="/movies">{t('Browse movies')}</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/showtimes">{t('View showtimes')}</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/cinemas">{t('Find a cinema')}</Link>
          </Button>
        </div>
      </InfoCard>
    </InfoPageShell>
  );
}

export function TermsPage() {
  const { t } = useTranslation('public');
  return (
    <InfoPageShell
      title={t('Terms of use', { ns: 'common' })}
      subtitle={t('What to know when you book, pay, cancel, and come to the cinema with CVA.')}
    >
      <InfoCard title={t('1. Booking and holding seats')}>
        <BulletList
          items={[
            t(
              'You can book online until about 5 minutes after the screening starts. A closed screening can no longer be selected.',
            ),
            t(
              'Each order is for one screening, with up to {{seats}} seats and {{portions}} snack portions.',
              { seats: MAX_ORDER_SEATS, portions: MAX_ORDER_PORTIONS },
            ),
            t(
              'Your seats are held for {{bill}} minutes while you review the bill, then {{payment}} minutes to pay. After that they are released for other customers.',
              { bill: BILL_HOLD_MINUTES, payment: PAYMENT_WINDOW_MINUTES },
            ),
            t(
              'Please do not leave a single empty seat between taken seats or at the end of a row, so that groups can still sit together.',
            ),
          ]}
        />
      </InfoCard>
      <InfoCard title={t('2. Payment')}>
        <BulletList
          items={[
            t(
              'Pay online by bank transfer or by scanning a QR code. Each order can total up to {{amount}}.',
              { amount: formatCurrency(MAX_ORDER_TOTAL_VND) },
            ),
            t(
              'Tickets are issued once the payment is confirmed. After that, the seats, screening, and day can no longer be changed.',
            ),
          ]}
        />
      </InfoCard>
      <InfoCard title={t('3. Cancellation and refunds')}>
        <BulletList
          items={[
            t(
              'Not paid yet: cancel at any time. The seats are released at once and nothing is charged.',
            ),
            ...CANCELLATION_TIERS.map(({ hours, percent }) =>
              t(
                'Already paid: cancel at least {{hours}} hours before the screening for a {{percent}}% refund.',
                { hours, percent },
              ),
            ),
            t(
              'A paid order is cancelled as a whole, not seat by seat, and only while no ticket has been scanned and no snacks have been collected.',
            ),
            t(
              'If your money arrives after the order has expired or been cancelled, or if you paid twice, you get 100% of that amount back.',
            ),
          ]}
        />
        <p>
          {t(
            'Refunds are sent to the bank account or MoMo wallet you enter on the booking page. We do not refund in cash.',
          )}
        </p>
      </InfoCard>
      <InfoCard title={t('4. Tickets and snacks at the cinema')}>
        <BulletList
          items={[
            t(
              'Show the QR ticket from your email or your booking page at the screening room. There is no need to print it.',
            ),
            t('Each QR code lets one person in once, so please do not share a photo of it.'),
            t(
              'Collect the snacks you ordered at the counter within 24 hours before the screening and until it ends.',
            ),
          ]}
        />
      </InfoCard>
      <InfoCard title={t('5. Age ratings')}>
        <p>{t('Check the rating on the movie page before you book:')}</p>
        <BulletList
          items={[
            t('P: for all ages.'),
            t('K: viewers under 13 need to come with a parent or guardian.'),
            t('T13, T16, T18: for viewers aged at least 13, 16, or 18.'),
          ]}
        />
      </InfoCard>
    </InfoPageShell>
  );
}

export function PrivacyPage() {
  const { t } = useTranslation('public');
  return (
    <InfoPageShell
      title={t('Privacy policy', { ns: 'common' })}
      subtitle={t('What CVA keeps about you, why we need it, and how you stay in control.')}
    >
      <InfoCard title={t('1. What we keep, and why')}>
        <BulletList
          items={[
            t(
              'Your name and email: to send tickets and verification codes, and to help you find your booking again.',
            ),
            t(
              'Your bookings: the movie, seats, snacks, payment status, and whether the ticket has been used.',
            ),
            t(
              'Your bank account or MoMo number: only when you are due a refund, to send the money to the right place.',
            ),
            t(
              'If you sign in with Google, we receive your name and email from Google, never your Google password.',
            ),
          ]}
        />
      </InfoCard>
      <InfoCard title={t('2. Your chats with the CVA Assistant')}>
        <BulletList
          items={[
            t(
              'You sign in to chat, and your conversations are saved to your account so you can read them again and continue later.',
            ),
            t(
              'You can rename or delete any conversation in the chat history. Deleting removes its messages for good.',
            ),
            t(
              'Your messages are processed by an AI service to write the answer, so please do not send passwords, verification codes, or bank details.',
            ),
            t('The assistant cannot see your bookings or account details.'),
          ]}
        />
      </InfoCard>
      <InfoCard
        title={t('3. How we keep it safe')}
        icon={<ShieldCheckIcon className="size-5 shrink-0 text-primary" aria-hidden="true" />}
      >
        <BulletList
          items={[
            t('Your password is scrambled before it is saved, so nobody at CVA can read it.'),
            t(
              'You pay on the page of a payment partner. CVA does not ask for or store your card number or banking password.',
            ),
            t(
              'Finding a guest booking takes a code sent to the email used to book, so others cannot open your tickets.',
            ),
            t(
              'If a sign-in looks reused by someone else, that session is ended and you are asked to sign in again.',
            ),
          ]}
        />
      </InfoCard>
      <InfoCard title={t('4. You are in control')}>
        <BulletList
          items={[
            t('Update your name, email, and password in your account.'),
            t('See which devices are signed in, and sign out of one or all of them.'),
            t(
              'Your browser only remembers what the site needs to work, such as your sign-in, language, and the order in progress.',
            ),
          ]}
        />
        <div className="flex flex-wrap gap-3 pt-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/account/security">{t('Open account security')}</Link>
          </Button>
        </div>
      </InfoCard>
    </InfoPageShell>
  );
}

export function SupportPage() {
  const { t } = useTranslation('public');

  const faqs = [
    {
      q: t('I booked without an account. How do I find my QR tickets?'),
      a: t(
        'Open My Tickets, enter the email used to book, and type the code we send you. You can then view your tickets or have them sent again.',
      ),
    },
    {
      q: t('I have paid but no email has arrived. What should I do?'),
      a: t(
        'Wait a few minutes and check the spam folder. Your tickets are also on the booking page, so you can open the QR code there.',
      ),
    },
    {
      q: t('Can I change my seats or screening after paying?'),
      a: t(
        'Not directly. If there is still time to cancel, cancel the order for a refund and book again.',
      ),
    },
    {
      q: t('My money arrived after the time ran out. Do I lose it?'),
      a: t(
        'No. You get 100% back. We email you to ask for your bank account or MoMo wallet, then cinema staff send the money.',
      ),
    },
    {
      q: t('How do I know where my refund is?'),
      a: t(
        'The booking page shows the refund status, and we email you once the money has been sent.',
      ),
    },
    {
      q: t('Can I get movie suggestions or ticket prices quickly?'),
      a: t(
        'Sign in and open the CVA Assistant in the bottom-right corner. It answers questions about movies, screenings, prices, and booking rules.',
      ),
    },
  ];

  return (
    <InfoPageShell
      title={t('Support', { ns: 'common' })}
      subtitle={t('Find an answer quickly, or get in touch with CVA.')}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5 rounded-2xl border border-white/10 bg-surface p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <MailIcon className="size-4 text-primary" aria-hidden="true" />
            {t('Support email')}
          </div>
          <p className="font-mono text-sm text-body-foreground">support@cinova.io.vn</p>
        </div>

        <div className="space-y-1.5 rounded-2xl border border-white/10 bg-surface p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <ClockIcon className="size-4 text-primary" aria-hidden="true" />
            {t('Support hours')}
          </div>
          <p className="text-sm text-body-foreground">{t('08:00 – 22:00 daily (Vietnam time)')}</p>
        </div>
      </div>

      <InfoCard title={t('Quick self-service')}>
        <div className="flex flex-wrap gap-3 pt-1">
          <Button asChild size="sm">
            <Link to="/tickets">{t('Look up booking')}</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/forgot-password">{t('Reset password')}</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/terms">{t('Cancellation & refund rules')}</Link>
          </Button>
        </div>
      </InfoCard>

      <InfoCard title={t('Frequently asked questions')}>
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
