import type { ColumnDef } from '@tanstack/react-table';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/client';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DataTable } from '@/components/data-table';
import { MovieCard, type MovieSummary } from '@/components/movie';
import { PageLoading } from '@/components/page-loading';
import { Button } from '@/components/ui/button';
import { OtpInput } from '@/components/ui/otp-input';
import { PasswordInput } from '@/components/ui/password-input';
import { useSession, type SessionUser } from '@/features/auth/session';
import { setAppLanguage } from '@/i18n';
import { AdminLayout } from '@/layouts/admin-layout';
import { SiteFooter } from '@/layouts/site-footer';
import { SiteHeader } from '@/layouts/site-header';
import { StaffLayout } from '@/layouts/staff-layout';
import { createTestQueryClient, renderWithProviders } from '../render';
import { QueryClientProvider } from '@tanstack/react-query';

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
  fullName: 'Nguyen Admin',
  role: 'admin',
  cinemaId: null,
  phone: null,
  dateOfBirth: null,
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00Z',
};

const sampleMovie: MovieSummary = {
  id: 'm1',
  slug: 'dune-part-two',
  title: 'Dune: Part Two',
  synopsis: 'Synopsis',
  genres: ['Sci-Fi'],
  ageRating: 'T13',
  status: 'now_showing',
  durationMinutes: 145,
  releaseDate: '2026-06-15',
  posterUrl: null,
  backdropUrl: null,
  isFeatured: false,
};

type Row = { id: string; name: string };
const columns: ColumnDef<Row>[] = [{ accessorKey: 'name', header: 'Name' }];

function OtpHarness() {
  const [value, setValue] = useState('');
  return <OtpInput value={value} onChange={setValue} />;
}

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('Shared layouts and components i18n (#332 PR 2)', () => {
  it('renders SiteHeader and SiteFooter in Vietnamese and switches live to English', async () => {
    await act(async () => {
      await setAppLanguage('vi');
    });
    useSessionMock.mockReturnValue({ user: null, status: 'unauthenticated' });

    const router = createMemoryRouter(
      [
        {
          path: '*',
          element: (
            <>
              <SiteHeader />
              <SiteFooter />
            </>
          ),
        },
      ],
      { initialEntries: ['/'] },
    );
    render(<RouterProvider router={router} />);

    expect(screen.getByRole('link', { name: 'Đang chiếu' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sắp chiếu' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Suất chiếu' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Rạp' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Vé của tôi' })).toBeInTheDocument();
    expect(screen.getByLabelText('Tìm phim')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Chân trang' })).toBeInTheDocument();
    expect(screen.getByText('Về chúng tôi')).toBeInTheDocument();
    expect(
      screen.getByText(`© ${new Date().getFullYear()} CVA. Bảo lưu mọi quyền.`),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Chuyển sang tiếng Anh' }));

    expect(screen.getByRole('link', { name: 'Now Showing' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByText('About us')).toBeInTheDocument();
  });

  it('renders AdminLayout sidebar, breadcrumbs, role label, and controls in Vietnamese', async () => {
    await act(async () => {
      await setAppLanguage('vi');
    });
    useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });

    const router = createMemoryRouter(
      [
        {
          path: '/admin',
          element: <AdminLayout />,
          children: [
            { index: true, element: <div>Overview</div> },
            { path: 'movies/new', element: <div>New movie</div> },
          ],
        },
      ],
      { initialEntries: ['/admin/movies/new'] },
    );
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    const adminNav = screen.getByRole('navigation', { name: 'Quản trị' });
    expect(within(adminNav).getByRole('link', { name: 'Tổng quan' })).toBeInTheDocument();
    expect(within(adminNav).getByRole('link', { name: 'Phim' })).toBeInTheDocument();
    expect(within(adminNav).getByRole('link', { name: 'Rạp' })).toBeInTheDocument();
    expect(within(adminNav).getByRole('link', { name: 'Bắp nước' })).toBeInTheDocument();
    expect(within(adminNav).getByRole('link', { name: 'Suất chiếu' })).toBeInTheDocument();
    expect(within(adminNav).getByRole('link', { name: 'Bảng giá' })).toBeInTheDocument();
    expect(within(adminNav).getByRole('link', { name: 'Đơn hàng' })).toBeInTheDocument();
    expect(within(adminNav).getByRole('link', { name: 'Báo cáo' })).toBeInTheDocument();

    const breadcrumb = screen.getByRole('navigation', { name: 'Đường dẫn trang' });
    expect(breadcrumb).toHaveTextContent('Quản trị');
    expect(breadcrumb).toHaveTextContent('Phim');
    expect(breadcrumb).toHaveTextContent('Thêm phim');

    expect(screen.getByRole('button', { name: 'Thu gọn thanh bên' })).toBeInTheDocument();

    const userTrigger = screen.getByRole('button', { name: /Nguyen Admin/ });
    fireEvent.pointerDown(userTrigger, { button: 0, ctrlKey: false });
    expect(await screen.findByText('Quản trị viên')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Về trang khách' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Khu vực nhân viên' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Đăng xuất' })).toBeInTheDocument();
  });

  it('renders StaffLayout navigation and attendance title in Vietnamese', async () => {
    await act(async () => {
      await setAppLanguage('vi');
    });
    useSessionMock.mockReturnValue({
      user: { ...adminUser, role: 'staff' },
      status: 'authenticated',
    });

    const router = createMemoryRouter(
      [
        {
          path: '/staff',
          element: <StaffLayout />,
          children: [{ path: 'showtimes/:id/attendance', element: <div>Body</div> }],
        },
      ],
      { initialEntries: ['/staff/showtimes/st-1/attendance'] },
    );
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    const staffNav = screen.getByRole('navigation', { name: 'Nhân viên' });
    expect(within(staffNav).getByRole('link', { name: 'Tổng quan' })).toBeInTheDocument();
    expect(within(staffNav).getByRole('link', { name: 'Quầy vé' })).toBeInTheDocument();
    expect(within(staffNav).getByRole('link', { name: 'Soát vé' })).toBeInTheDocument();
    expect(within(staffNav).getByRole('link', { name: 'Danh sách khán giả' })).toBeInTheDocument();
    expect(within(staffNav).getByRole('link', { name: 'Hoàn tiền' })).toBeInTheDocument();
    expect(screen.getAllByText('Danh sách khán giả').length).toBeGreaterThanOrEqual(2);
  });

  it('renders DataTable, ConfirmDialog, PageLoading, MovieCard, PasswordInput and OtpInput in Vietnamese', async () => {
    await act(async () => {
      await setAppLanguage('vi');
    });

    const tableView = render(
      <DataTable
        label="Phim"
        columns={columns}
        data={[
          { id: '1', name: 'A' },
          { id: '2', name: 'B' },
          { id: '3', name: 'C' },
        ]}
        pageSize={2}
      />,
    );
    expect(screen.getByText('Trang 1 / 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Trang trước' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Trang sau' })).toBeInTheDocument();
    tableView.unmount();

    const emptyErrorView = render(
      <>
        <DataTable label="Phim" columns={columns} data={[]} />
        <DataTable
          label="Lỗi"
          columns={columns}
          data={[]}
          error={new ApiError(0, 'NETWORK_ERROR', 'raw')}
          onRetry={() => {}}
        />
        <PageLoading />
      </>,
    );
    expect(screen.getByText('Không có dữ liệu')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.',
    );
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Đang tải…');
    emptyErrorView.unmount();

    const dialogView = render(
      <ConfirmDialog
        title="Xóa bản nháp?"
        onConfirm={() => {}}
        trigger={<Button>Mở hộp thoại</Button>}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Mở hộp thoại' }));
    expect(await screen.findByRole('button', { name: 'Hủy' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xác nhận' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đóng' })).toBeInTheDocument();
    dialogView.unmount();

    const cardView = renderWithProviders(<MovieCard movie={sampleMovie} />);
    expect(screen.getByRole('link', { name: 'Xem chi tiết phim Dune: Part Two' })).toBeVisible();
    expect(screen.getByText('Đang chiếu')).toBeInTheDocument();
    expect(screen.getByText('Không có áp phích')).toBeInTheDocument();
    expect(screen.getByText('145 phút, 2026')).toBeInTheDocument();
    cardView.unmount();

    const inputsView = render(
      <>
        <PasswordInput aria-label="Mật khẩu" />
        <OtpHarness />
      </>,
    );
    const toggle = screen.getByRole('button', { name: 'Hiện mật khẩu' });
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Ẩn mật khẩu' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Mã xác thực' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Chữ số 1' })).toBeInTheDocument();
    inputsView.unmount();

    await act(async () => {
      await setAppLanguage('en');
    });
    render(
      <>
        <PasswordInput aria-label="Password" />
        <OtpHarness />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Show password' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Verification code' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Digit 1' })).toBeInTheDocument();
  });
});
