import { ChevronDown, Menu, Search, User } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Link, useLocation, useNavigate } from 'react-router';
import { LanguageSwitcher } from '@/components/language-switcher';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { canEnterAdmin } from '@/features/admin/admin-modules';
import { canEnterStaff } from '@/features/staff/staff-modules';
import { loginPath } from '@/features/auth/return-to';
import { signOut, useSession } from '@/features/auth/session';
import { isNavItemActive, navItems } from '@/layouts/nav-items';
import { SiteLogo } from '@/layouts/site-logo';
import { cn } from '@/lib/cn';

const navLinkClass =
  'rounded-md px-3 py-2 text-sm/[21px] font-medium whitespace-nowrap drop-shadow-[0_1px_3px_rgba(0,0,0,0.75)]';

function SearchForm({
  className,
  inputClassName,
  onSubmitted,
}: {
  className?: string;
  inputClassName?: string;
  onSubmitted?: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = new FormData(event.currentTarget).get('q')?.toString().trim() ?? '';
    navigate(query ? `/movies?q=${encodeURIComponent(query)}` : '/movies');
    onSubmitted?.();
  }

  return (
    <form role="search" action="/movies" onSubmit={handleSubmit} className={className}>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle-foreground" />
        <Input
          type="search"
          name="q"
          aria-label={t('Search movies')}
          placeholder={t('Search movies...')}
          className={cn(
            'h-9 w-48 rounded-lg border-white/10 bg-white/10 pr-3 pl-9 text-xs placeholder:text-subtle-foreground',
            inputClassName,
          )}
        />
      </div>
    </form>
  );
}

function NavItemBadge({ children }: { children: string }) {
  return (
    <span className="rounded-sm bg-primary/50 px-1.5 py-0.5 text-[10px]/[10px] font-bold text-black">
      {children}
    </span>
  );
}

function NavItems({
  className,
  itemClassName,
  onNavigate,
}: {
  className?: string;
  itemClassName?: string;
  onNavigate?: () => void;
}) {
  const { t } = useTranslation();
  const location = useLocation();

  return (
    <ul className={className}>
      {navItems.map((item) => {
        const active = item.to !== undefined && isNavItemActive(location, item.to);
        // i18n-dynamic
        const label = t(item.label);
        return (
          <li key={item.label}>
            {item.disabled ? (
              <span
                aria-disabled="true"
                className={cn(
                  navLinkClass,
                  'inline-flex items-center gap-1.5 text-subtle-foreground opacity-60',
                  itemClassName,
                )}
              >
                {item.badge && <NavItemBadge>{item.badge}</NavItemBadge>}
                {label}
              </span>
            ) : (
              <Link
                to={item.to}
                onClick={onNavigate}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  navLinkClass,
                  'inline-flex items-center gap-1.5 text-soft-foreground hover:bg-white/10 hover:text-white',
                  active && 'bg-white/10 text-white',
                  itemClassName,
                )}
              >
                {item.badge && <NavItemBadge>{item.badge}</NavItemBadge>}
                {label}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const accountPillClass =
  'h-auto min-w-[115px] rounded-full bg-primary px-4 py-2 text-xs font-semibold whitespace-nowrap text-primary-foreground shadow-[0_1px_1px_rgba(0,0,0,0.08)] hover:bg-primary-strong';

function AccountArea() {
  const { t } = useTranslation();
  const { user, status } = useSession();
  const location = useLocation();
  const navigate = useNavigate();

  if (status === 'loading') {
    return (
      <div aria-hidden="true" className="h-8 w-[115px] animate-pulse rounded-full bg-white/10" />
    );
  }

  if (status === 'unauthenticated' || !user) {
    const loginTo =
      location.pathname === '/login' || location.pathname === '/register'
        ? `/login${location.search}`
        : loginPath(`${location.pathname}${location.search}`);
    return (
      <Button asChild className={accountPillClass}>
        <Link to={loginTo}>
          <User className="size-3.5" />
          {t('Sign in')}
        </Link>
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className={cn(accountPillClass, 'inline-flex items-center gap-2')}>
          <User className="size-3.5 shrink-0" />
          <span className="max-w-20 truncate sm:max-w-40">{user.fullName}</span>
          <ChevronDown className="size-3.5 shrink-0" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="truncate">{user.fullName}</span>
          <span className="truncate text-xs font-normal text-muted-foreground">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {user.role === 'customer' && (
          <DropdownMenuItem asChild>
            <Link to="/account">{t('Account')}</Link>
          </DropdownMenuItem>
        )}
        {canEnterAdmin(user.role) && (
          <DropdownMenuItem asChild>
            <Link to="/admin">{t('Admin')}</Link>
          </DropdownMenuItem>
        )}
        {canEnterStaff(user.role) && (
          <DropdownMenuItem asChild>
            <Link to="/staff">{t('Staff workspace')}</Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onSelect={() => {
            void signOut()
              .then(() => navigate('/'))
              .catch(() =>
                toast.error(t('Could not sign out. Check your connection and try again.')),
              );
          }}
        >
          {t('Sign out')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MobileMenu() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('Open menu')}
        className="text-white xl:hidden"
        onClick={() => setOpen(true)}
      >
        <Menu className="size-5" />
      </Button>
      <SheetContent side="right" className="w-72 gap-6 p-4">
        <SheetHeader className="p-0">
          <SheetTitle className="sr-only">{t('Menu')}</SheetTitle>
        </SheetHeader>
        <SearchForm className="md:hidden" inputClassName="w-full" onSubmitted={close} />
        <nav aria-label={t('Mobile')}>
          <NavItems
            className="flex flex-col gap-1"
            itemClassName="flex w-full"
            onNavigate={close}
          />
        </nav>
      </SheetContent>
    </Sheet>
  );
}

export function SiteHeader() {
  const { t } = useTranslation();

  return (
    <header className="absolute inset-x-0 top-0 z-40 h-16 lg:h-[85px]">
      <div className="mx-auto flex h-full max-w-[1840px] items-center justify-between gap-3 px-4 sm:gap-6 md:px-6 lg:px-10">
        <div className="flex shrink-0 items-center gap-6">
          <SiteLogo textClassName="hidden md:inline" />
          <SearchForm className="hidden md:block" />
        </div>
        <nav aria-label={t('Primary')} className="hidden xl:block">
          <NavItems className="flex items-center gap-1" />
        </nav>
        <div className="flex shrink-0 items-center gap-2">
          <LanguageSwitcher />
          <MobileMenu />
          <AccountArea />
        </div>
      </div>
    </header>
  );
}
