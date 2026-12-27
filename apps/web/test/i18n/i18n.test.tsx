import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { CinemaPublic } from '@/api/generated/model';
import { LanguageSwitcher } from '@/components/language-switcher';
import { useSession, type SessionUser } from '@/features/auth/session';
import { CinemasPage } from '@/features/public/cinemas-page';
import { Forbidden } from '@/features/public/forbidden';
import { NotFound } from '@/features/public/not-found';
import {
  DEFAULT_LANGUAGE,
  i18n,
  LANGUAGE_STORAGE_KEY,
  readStoredLanguage,
  setAppLanguage,
} from '@/i18n';
import { AdminLayout } from '@/layouts/admin-layout';
import { SiteHeader } from '@/layouts/site-header';
import { StaffLayout } from '@/layouts/staff-layout';
import { renderWithProviders } from '../render';

vi.mock('@/features/auth/session', async () => {
  const actual =
    await vi.importActual<typeof import('@/features/auth/session')>('@/features/auth/session');
  return { ...actual, useSession: vi.fn() };
});

vi.mock('@/features/staff/use-working-cinema', () => ({
  useWorkingCinema: () => ({ cinemaName: 'CTS Nguyen Hue' }),
}));

const useSessionMock = vi.mocked(useSession);

const adminUser: SessionUser = {
  id: 'u-admin',
  email: 'admin@cinema.local',
  fullName: 'Admin User',
  role: 'admin',
  cinemaId: null,
  phone: null,
  dateOfBirth: null,
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00Z',
};

const sampleCinemas: CinemaPublic[] = [
  {
    id: 'c1',
    name: 'CTS Landmark 81',
    slug: 'cts-landmark-81',
    streetAddress: '720A Dien Bien Phu',
    ward: 'Ward 22, Binh Thanh',
    province: 'Ho Chi Minh City',
    phone: '028 3899 8888',
  },
  {
    id: 'c2',
    name: 'CTS Royal City',
    slug: 'cts-royal-city',
    streetAddress: '72A Nguyen Trai',
    ward: 'Thuong Dinh, Thanh Xuan',
    province: 'Hanoi',
    phone: null,
  },
];

function cinemaPageResponse(data: CinemaPublic[], total = data.length, totalPages = 1) {
  return new Response(
    JSON.stringify({
      success: true,
      data,
      meta: {
        total,
        page: 1,
        limit: 12,
        totalPages,
        hasNextPage: totalPages > 1,
        hasPreviousPage: false,
      },
      message: 'OK',
      timestamp: '2026-12-27T00:00:00Z',
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('i18n foundation (#332)', () => {
  it('defaults to Vietnamese even when localStorage is empty or blocked', async () => {
    window.localStorage.clear();
    expect(DEFAULT_LANGUAGE).toBe('vi');
    expect(readStoredLanguage()).toBe('vi');

    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });

    expect(readStoredLanguage()).toBe('vi');
    await act(async () => {
      await setAppLanguage('vi');
    });
    expect(i18n.language).toBe('vi');
    expect(document.documentElement.lang).toBe('vi');
  });

  it('switches language via LanguageSwitcher, persists to localStorage, and updates html lang and Zod locale', async () => {
    await act(async () => {
      await setAppLanguage('vi');
    });
    render(<LanguageSwitcher />);

    expect(document.documentElement.lang).toBe('vi');
    expect(screen.getByRole('button', { name: 'Chuyển sang tiếng Việt' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const viEmailResult = z.email().safeParse('not-an-email');
    expect(viEmailResult.success).toBe(false);
    const viZodMessage = viEmailResult.success ? '' : viEmailResult.error.issues[0].message;

    fireEvent.click(screen.getByRole('button', { name: 'Chuyển sang tiếng Anh' }));

    expect(i18n.language).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en');
    expect(readStoredLanguage()).toBe('en');
    expect(screen.getByRole('button', { name: 'Switch to English' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const enEmailResult = z.email().safeParse('not-an-email');
    expect(enEmailResult.success).toBe(false);
    const enZodMessage = enEmailResult.success ? '' : enEmailResult.error.issues[0].message;
    expect(enZodMessage).not.toBe(viZodMessage);

    // Switching back to Vietnamese updates persistence too.
    fireEvent.click(screen.getByRole('button', { name: 'Switch to Vietnamese' }));
    expect(i18n.language).toBe('vi');
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('vi');
  });

  it('renders the VI/EN LanguageSwitcher in customer, admin and staff layout headers', () => {
    useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });

    const headerRouter = createMemoryRouter([{ path: '*', element: <SiteHeader /> }], {
      initialEntries: ['/'],
    });
    const headerView = render(<RouterProvider router={headerRouter} />);
    expect(screen.getByRole('group', { name: 'Language' })).toBeInTheDocument();
    headerView.unmount();

    const adminRouter = createMemoryRouter(
      [{ path: '/admin', element: <AdminLayout />, children: [{ index: true, element: <div /> }] }],
      { initialEntries: ['/admin'] },
    );
    const adminView = render(<RouterProvider router={adminRouter} />);
    expect(screen.getByRole('group', { name: 'Language' })).toBeInTheDocument();
    adminView.unmount();

    const staffRouter = createMemoryRouter(
      [{ path: '/staff', element: <StaffLayout />, children: [{ index: true, element: <div /> }] }],
      { initialEntries: ['/staff'] },
    );
    const staffView = render(<RouterProvider router={staffRouter} />);
    expect(screen.getByRole('group', { name: 'Language' })).toBeInTheDocument();
    staffView.unmount();
  });

  it('renders the exemplar CinemasPage in Vietnamese with interpolation, pluralization, and Trans, and updates live when switching to English', async () => {
    await act(async () => {
      await setAppLanguage('vi');
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => Promise.resolve(cinemaPageResponse(sampleCinemas, 2, 2))),
    );

    renderWithProviders(
      <>
        <LanguageSwitcher />
        <CinemasPage />
      </>,
      { path: '/cinemas' },
    );

    expect(await screen.findByRole('heading', { name: 'Hệ thống rạp' })).toBeInTheDocument();
    expect(screen.getByLabelText('Tìm rạp')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tìm kiếm' })).toBeInTheDocument();
    expect(
      await screen.findByRole('link', { name: 'Xem chi tiết rạp CTS Landmark 81' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Đang hiển thị 2 trên tổng số 2 rạp')).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.textContent === 'Trang 1 / 2')).toBeInTheDocument();

    // Switch live to English: plural ("cinemas"), interpolation, and <Trans> all update immediately.
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển sang tiếng Anh' }));

    expect(await screen.findByRole('heading', { name: 'Cinemas' })).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'View details for CTS Landmark 81' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Showing 2 of 2 cinemas')).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.textContent === 'Page 1 of 2')).toBeInTheDocument();
  });

  it('uses singular English plural form when count is 1 and Vietnamese form in vi', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockImplementation(() => Promise.resolve(cinemaPageResponse([sampleCinemas[0]], 1, 1))),
    );

    renderWithProviders(<CinemasPage />, { path: '/cinemas' });
    expect(await screen.findByText('Showing 1 of 1 cinema')).toBeInTheDocument();

    await act(async () => {
      await setAppLanguage('vi');
    });
    expect(await screen.findByText('Đang hiển thị 1 trên tổng số 1 rạp')).toBeInTheDocument();
  });

  it('renders NotFound and Forbidden pages in Vietnamese', async () => {
    await act(async () => {
      await setAppLanguage('vi');
    });

    const notFoundView = renderWithProviders(<NotFound />);
    expect(screen.getByRole('heading', { name: 'Không tìm thấy trang' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về trang chủ' })).toBeInTheDocument();
    notFoundView.unmount();

    renderWithProviders(<Forbidden />);
    expect(screen.getByRole('heading', { name: 'Không có quyền truy cập' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về trang chủ' })).toBeInTheDocument();
  });
});
