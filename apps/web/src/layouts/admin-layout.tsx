import {
  ChevronDownIcon,
  ChevronRightIcon,
  LayoutGridIcon,
  LogOutIcon,
  MenuIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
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
import { adminModules, adminRoutes, visibleAdminModules } from '@/features/admin/admin-modules';
import { signOut, useSession } from '@/features/auth/session';
import { canEnterStaff } from '@/features/staff/staff-modules';
import { tKey } from '@/i18n';
import { getRoleLabel } from '@/layouts/role-label';
import { SiteLogo } from '@/layouts/site-logo';
import { cn } from '@/lib/cn';

const SIDEBAR_STORAGE_KEY = 'admin-sidebar-collapsed';

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

const navLinkClass =
  (collapsed: boolean) =>
  ({ isActive }: { isActive: boolean }) =>
    cn(
      'flex items-center rounded-lg py-2.5 text-sm font-medium transition-colors',
      collapsed ? 'justify-center px-2' : 'gap-2.5 px-3',
      isActive
        ? 'bg-white/10 text-foreground'
        : 'text-muted-foreground hover:bg-white/5 hover:text-foreground',
    );

function AdminNav({
  collapsed = false,
  onNavigate,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const { t } = useTranslation(['admin', 'common']);
  const { user } = useSession();
  const modules = user ? visibleAdminModules(user.role) : [];

  return (
    <nav aria-label={t('Admin')} className="grid gap-1">
      <NavLink
        to="/admin"
        end
        title={collapsed ? t('Overview') : undefined}
        onClick={onNavigate}
        className={navLinkClass(collapsed)}
      >
        <LayoutGridIcon className="size-4 shrink-0" aria-hidden="true" />
        <span className={collapsed ? 'sr-only' : 'truncate'}>{t('Overview')}</span>
      </NavLink>
      {modules.map((m) => {
        // i18n-dynamic
        const label = t(m.label);
        return (
          <NavLink
            key={m.path}
            to={`/admin/${m.path}`}
            title={collapsed ? label : undefined}
            onClick={onNavigate}
            className={navLinkClass(collapsed)}
          >
            <m.icon className="size-4 shrink-0" aria-hidden="true" />
            <span className={collapsed ? 'sr-only' : 'truncate'}>{label}</span>
          </NavLink>
        );
      })}
    </nav>
  );
}

type Crumb = { label: string; to?: string };

const ADMIN_CRUMB = tKey('Admin');
const OVERVIEW_CRUMB = tKey('Overview');

function breadcrumbs(pathname: string): Crumb[] {
  const segment = pathname.replace(/^\/admin\/?/, '').split('/')[0];
  const mod = adminModules.find((m) => m.path === segment);
  const hidden = adminRoutes.find((r) => matchPath(`/admin/${r.path}`, pathname));

  if (!segment) return [{ label: ADMIN_CRUMB }, { label: OVERVIEW_CRUMB }];
  if (hidden && mod && hidden.label !== mod.label) {
    return [
      { label: ADMIN_CRUMB, to: '/admin' },
      { label: mod.label, to: `/admin/${mod.path}` },
      { label: hidden.label },
    ];
  }
  return [
    { label: ADMIN_CRUMB, to: '/admin' },
    { label: hidden?.label ?? mod?.label ?? OVERVIEW_CRUMB },
  ];
}

function AdminBreadcrumb({ pathname }: { pathname: string }) {
  const { t } = useTranslation(['admin', 'common']);
  const crumbs = breadcrumbs(pathname);
  return (
    <nav aria-label={t('Breadcrumb')} className="flex min-w-0 items-center gap-2 text-sm">
      {crumbs.map((crumb, index) => {
        const last = index === crumbs.length - 1;
        // i18n-dynamic
        const label = t(crumb.label);
        return (
          <span key={`${crumb.label}-${index}`} className="flex min-w-0 items-center gap-2">
            {index > 0 && (
              <ChevronRightIcon
                className="size-3.5 shrink-0 text-muted-foreground/70"
                aria-hidden="true"
              />
            )}
            {last || !crumb.to ? (
              <span
                aria-current={last ? 'page' : undefined}
                className={cn(
                  'truncate',
                  last ? 'font-semibold text-foreground' : 'text-muted-foreground',
                )}
              >
                {label}
              </span>
            ) : (
              <Link
                to={crumb.to}
                className="truncate text-muted-foreground transition-colors hover:text-foreground"
              >
                {label}
              </Link>
            )}
          </span>
        );
      })}
    </nav>
  );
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
        {canEnterStaff(user.role) && (
          <DropdownMenuItem asChild>
            <Link to="/staff">{t('Staff workspace')}</Link>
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

export function AdminLayout() {
  const { t } = useTranslation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const location = useLocation();

  function toggleSidebar() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors in private mode or restricted environments.
      }
      return next;
    });
  }

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <a
        href="#admin-main"
        className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        {t('Skip to content')}
      </a>

      <aside
        className={cn(
          'fixed inset-y-0 left-0 hidden flex-col gap-6 border-r border-border bg-panel py-4 transition-[width] duration-200 lg:flex',
          collapsed ? 'w-[72px] px-2.5' : 'w-64 px-4',
        )}
      >
        <div className={cn('flex items-center', collapsed && 'justify-center')}>
          <SiteLogo textClassName={collapsed ? 'sr-only' : undefined} />
        </div>
        <AdminNav collapsed={collapsed} />
      </aside>

      <div
        className={cn(
          'flex min-h-dvh flex-col transition-[padding] duration-200',
          collapsed ? 'lg:pl-[72px]' : 'lg:pl-64',
        )}
      >
        <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-border bg-panel/95 px-4 backdrop-blur-sm lg:px-6">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('Open menu')}
            className="lg:hidden"
            onClick={() => setMenuOpen(true)}
          >
            <MenuIcon className="size-5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={collapsed ? t('Expand sidebar') : t('Collapse sidebar')}
            title={collapsed ? t('Expand sidebar') : t('Collapse sidebar')}
            className="hidden shrink-0 lg:inline-flex"
            onClick={toggleSidebar}
          >
            {collapsed ? (
              <PanelLeftOpenIcon className="size-4" aria-hidden="true" />
            ) : (
              <PanelLeftCloseIcon className="size-4" aria-hidden="true" />
            )}
          </Button>
          <AdminBreadcrumb pathname={location.pathname} />
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <LanguageSwitcher />
            <UserMenu />
          </div>
        </header>

        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetContent side="left" className="w-72 gap-6 bg-panel p-4">
            <SheetHeader className="p-0">
              <SheetTitle className="sr-only">{t('Admin menu')}</SheetTitle>
              <SiteLogo />
            </SheetHeader>
            <AdminNav onNavigate={() => setMenuOpen(false)} />
          </SheetContent>
        </Sheet>

        <main id="admin-main" tabIndex={-1} className="flex-1 px-4 py-6 outline-none lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
