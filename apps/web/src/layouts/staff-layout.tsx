import {
  ChevronDownIcon,
  LayoutGridIcon,
  LogOutIcon,
  MenuIcon,
  ShieldIcon,
  UserIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, matchPath, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { toast } from 'sonner';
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
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { canEnterAdmin } from '@/features/admin/admin-modules';
import { signOut, useSession } from '@/features/auth/session';
import { staffModules, visibleStaffModules } from '@/features/staff/staff-modules';
import { useWorkingCinema } from '@/features/staff/use-working-cinema';
import { tKey } from '@/i18n';
import { getRoleLabel } from '@/layouts/role-label';
import { SiteLogo } from '@/layouts/site-logo';
import { cn } from '@/lib/cn';

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
    isActive
      ? 'bg-white/10 text-foreground'
      : 'text-muted-foreground hover:bg-white/5 hover:text-foreground',
  );

function StaffNav({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation(['staff', 'common']);
  const { user } = useSession();
  const modules = user ? visibleStaffModules(user.role) : [];

  return (
    <nav aria-label={t('Staff')} className="grid gap-1">
      <NavLink to="/staff" end onClick={onNavigate} className={navLinkClass}>
        <LayoutGridIcon className="size-4 shrink-0" aria-hidden="true" />
        {t('Overview')}
      </NavLink>
      {modules.map((m) => (
        <NavLink key={m.path} to={`/staff/${m.path}`} onClick={onNavigate} className={navLinkClass}>
          <m.icon className="size-4 shrink-0" aria-hidden="true" />
          {/* i18n-dynamic */}
          {t(m.label)}
        </NavLink>
      ))}
    </nav>
  );
}

const ATTENDANCE_TITLE = tKey('Attendance', 'staff');
const OVERVIEW_TITLE = tKey('Overview');

function sectionTitle(pathname: string): string {
  if (matchPath('/staff/showtimes/:id/attendance', pathname)) return ATTENDANCE_TITLE;
  const segment = pathname.replace(/^\/staff\/?/, '').split('/')[0];
  return staffModules.find((m) => m.path === segment)?.label ?? OVERVIEW_TITLE;
}

function UserMenu() {
  const { t } = useTranslation();
  const { user } = useSession();
  const navigate = useNavigate();
  if (!user) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-2 text-xs font-semibold whitespace-nowrap text-foreground hover:bg-white/15"
        >
          <UserIcon className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="max-w-40 truncate">{user.fullName}</span>
          <ChevronDownIcon className="size-3.5 shrink-0" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="truncate">{user.fullName}</span>
          <span className="truncate text-xs font-normal text-muted-foreground">{user.email}</span>
          <span className="mt-1 inline-flex w-fit rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-primary uppercase">
            {getRoleLabel(user.role, t)}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/">{t('Back to site')}</Link>
        </DropdownMenuItem>
        {canEnterAdmin(user.role) && (
          <DropdownMenuItem asChild>
            <Link to="/admin">
              <ShieldIcon className="size-4" aria-hidden="true" />
              {t('Admin')}
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onSelect={() => {
            void signOut()
              .then(() => navigate('/login'))
              .catch(() =>
                toast.error(t('Could not sign out. Check your connection and try again.')),
              );
          }}
        >
          <LogOutIcon className="size-4" aria-hidden="true" />
          {t('Sign out')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function StaffLayout() {
  const { t } = useTranslation(['staff', 'common']);
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const { cinemaName } = useWorkingCinema();

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <a
        href="#staff-main"
        className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        {t('Skip to content')}
      </a>

      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col gap-6 border-r border-border bg-panel p-4 lg:flex print:hidden">
        <SiteLogo />
        <StaffNav />
      </aside>

      <div className="flex min-h-dvh flex-col lg:pl-64 print:pl-0">
        <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-border bg-panel/95 px-4 backdrop-blur-sm lg:px-8 print:hidden">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('Open menu')}
            className="lg:hidden"
            onClick={() => setMenuOpen(true)}
          >
            <MenuIcon className="size-5" />
          </Button>
          <div className="flex min-w-0 flex-col sm:flex-row sm:items-center sm:gap-3">
            {/* i18n-dynamic */}
            <p className="truncate text-sm font-semibold">{t(sectionTitle(location.pathname))}</p>
            {cinemaName && (
              <p className="truncate text-xs text-muted-foreground sm:text-sm">{cinemaName}</p>
            )}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <LanguageSwitcher />
            <UserMenu />
          </div>
        </header>

        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetContent side="left" className="w-72 gap-6 bg-panel p-4">
            <SheetHeader className="p-0">
              <SheetTitle className="sr-only">{t('Staff menu')}</SheetTitle>
              <SiteLogo />
            </SheetHeader>
            <StaffNav onNavigate={() => setMenuOpen(false)} />
          </SheetContent>
        </Sheet>

        <main
          id="staff-main"
          tabIndex={-1}
          className="flex-1 px-4 py-6 outline-none lg:px-8 print:p-0"
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
}
