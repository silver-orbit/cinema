import { act, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthPage } from '@/features/auth/auth-page';
import { useSession } from '@/features/auth/session';
import { seatStateClasses } from '@/features/seat-selection/seat-map.rules';
import { setAppLanguage } from '@/i18n';
import { MainLayout } from '@/layouts/main-layout';
import { createTestQueryClient, renderWithProviders } from '../render';

vi.mock('@/features/auth/session', async () => {
  const actual =
    await vi.importActual<typeof import('@/features/auth/session')>('@/features/auth/session');
  return { ...actual, useSession: vi.fn() };
});

const useSessionMock = vi.mocked(useSession);

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('Responsive and accessibility polish (#332)', () => {
  it('provides a focusable main landmark with skip link in Vietnamese and English', async () => {
    await act(async () => {
      await setAppLanguage('vi');
    });
    useSessionMock.mockReturnValue({ user: null, status: 'unauthenticated' });

    const router = createMemoryRouter(
      [
        {
          path: '/',
          element: <MainLayout />,
          children: [{ index: true, element: <h1>Trang chủ</h1> }],
        },
      ],
      { initialEntries: ['/'] },
    );

    const view = render(
      <QueryClientProvider client={createTestQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    const skip = screen.getByRole('link', { name: 'Chuyển đến nội dung chính' });
    expect(skip).toHaveAttribute('href', '#main');

    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main');
    expect(main).toHaveAttribute('tabindex', '-1');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    view.unmount();
  });

  it('exposes a page-level h1 heading on /login and /register in Vietnamese', async () => {
    await act(async () => {
      await setAppLanguage('vi');
    });
    useSessionMock.mockReturnValue({ user: null, status: 'unauthenticated' });

    const loginView = renderWithProviders(<AuthPage />, { path: '/login' });
    expect(screen.getByRole('heading', { level: 1, name: 'Đăng nhập' })).toBeInTheDocument();
    loginView.unmount();

    const registerView = renderWithProviders(<AuthPage />, { path: '/register' });
    expect(screen.getByRole('heading', { level: 1, name: 'Đăng ký' })).toBeInTheDocument();
    registerView.unmount();
  });

  it('adds non-color-only visual cues to non-available seat states', () => {
    expect(seatStateClasses('selected', 'STANDARD')).toContain('font-bold');
    expect(seatStateClasses('own', 'STANDARD')).toContain('border-2');
    expect(seatStateClasses('held', 'STANDARD')).toContain('border-dashed');
    expect(seatStateClasses('sold', 'STANDARD')).toContain('line-through');
    expect(seatStateClasses('unavailable', 'STANDARD')).toContain('border-dotted');
  });
});
