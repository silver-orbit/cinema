import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/client';
import { MovieCard, type MovieSummary } from '@/components/movie';
import { AccountLayout } from '@/features/account/account-layout';
import { AccountProfilePage } from '@/features/account/profile-page';
import { PriceCards } from '@/features/ai-chat/cards/price-cards';
import { ChatComposer } from '@/features/ai-chat/chat-composer';
import { chatErrorMessage } from '@/features/ai-chat/chat-error';
import { ChatHeader, ChatStatusLine } from '@/features/ai-chat/chat-header';
import { ChatSignIn } from '@/features/ai-chat/chat-sign-in';
import { ChatWelcome } from '@/features/ai-chat/chat-welcome';
import { AuthPage } from '@/features/auth/auth-page';
import { ForgotPassword } from '@/features/auth/forgot-password';
import { useSession, type SessionUser } from '@/features/auth/session';
import { BookingLookupRequestStep } from '@/features/booking-lookup/booking-lookup-request-step';
import { getOrderStatusBadge } from '@/features/bookings/booking.helpers';
import { OrderCancellationPanel } from '@/features/bookings/order-cancellation-panel';
import { OrderRefundsPanel } from '@/features/bookings/order-refunds-panel';
import { HeroCarousel } from '@/features/public/hero-carousel';
import { TIME_PRESETS } from '@/features/showtimes/screening-selector/screening-selector.search';
import { ElectronicTicketsPanel } from '@/features/tickets/electronic-tickets-panel';
import { getTicketStatusMeta } from '@/features/tickets/ticket-format';
import { i18n, setAppLanguage } from '@/i18n';
import { createTestQueryClient, renderWithProviders } from '../render';

vi.mock('@/features/auth/session', async () => {
  const actual =
    await vi.importActual<typeof import('@/features/auth/session')>('@/features/auth/session');
  return { ...actual, useSession: vi.fn() };
});

vi.mock('@/features/tickets/ticket-qr-code', () => ({
  TicketQrCode: ({ seatLabel }: { seatLabel: string }) => (
    <div data-testid={`qr-${seatLabel}`}>QR {seatLabel}</div>
  ),
}));

const useSessionMock = vi.mocked(useSession);

const customerUser: SessionUser = {
  id: 'u-cust',
  email: 'an@cinema.local',
  fullName: 'Nguyễn Văn An',
  role: 'customer',
  cinemaId: null,
  phone: '0901234567',
  dateOfBirth: '1998-05-10',
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00Z',
};

const sampleMovie: MovieSummary = {
  id: 'm1',
  slug: 'dune-part-two',
  title: 'Dune: Part Two',
  synopsis: 'Epic desert saga.',
  genres: ['Sci-Fi', 'Action'],
  ageRating: 'T13',
  status: 'now_showing',
  durationMinutes: 166,
  releaseDate: '2026-06-15',
  posterUrl: null,
  backdropUrl: null,
  isFeatured: true,
};

afterEach(() => {
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Customer-facing pages and flows i18n (#332 PR 3)', () => {
  it('renders HeroCarousel, MovieCard genres and showtime presets in Vietnamese and switches live to English', async () => {
    await act(async () => {
      await setAppLanguage('vi');
    });

    const view = renderWithProviders(
      <>
        <HeroCarousel movies={[sampleMovie]} />
        <MovieCard movie={sampleMovie} />
      </>,
    );

    expect(screen.getByText('Nổi bật')).toBeInTheDocument();
    expect(screen.getByText('Phân loại T13')).toBeInTheDocument();
    expect(screen.getAllByText('Khoa học viễn tưởng')).toHaveLength(2);
    expect(screen.getAllByText('Hành động')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Mua vé' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Xem tất cả phim' })).toBeInTheDocument();
    expect(i18n.t(TIME_PRESETS.morning.label, { ns: 'public' })).toBe('Sáng (trước 12:00)');
    expect(i18n.t(TIME_PRESETS.evening.label, { ns: 'public' })).toBe('Tối (17:00–22:00)');

    await act(async () => {
      await setAppLanguage('en');
    });

    expect(screen.getByText('Featured')).toBeInTheDocument();
    expect(screen.getAllByText('Sci-Fi')).toHaveLength(2);
    expect(screen.getAllByText('Action')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Buy Tickets' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View All Movies' })).toBeInTheDocument();
    expect(i18n.t(TIME_PRESETS.morning.label, { ns: 'public' })).toBe('Morning (before 12:00)');
    view.unmount();
  });

  it('renders AuthPage with Vietnamese labels and Zod validation messages, plus ForgotPassword', async () => {
    await act(async () => {
      await setAppLanguage('vi');
    });
    useSessionMock.mockReturnValue({ user: null, status: 'unauthenticated' });

    const authView = renderWithProviders(<AuthPage />, { path: '/login' });
    expect(screen.getByRole('tab', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Đăng ký' })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Mật khẩu/)).toBeInTheDocument();
    expect(screen.getByText('Ghi nhớ đăng nhập')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Quên mật khẩu?' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
    expect(await screen.findByText('Vui lòng nhập địa chỉ email hợp lệ')).toBeInTheDocument();
    expect(screen.getByText('Vui lòng nhập mật khẩu')).toBeInTheDocument();

    await act(async () => {
      await setAppLanguage('en');
    });
    expect(screen.getByRole('tab', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Sign up' })).toBeInTheDocument();
    authView.unmount();

    await act(async () => {
      await setAppLanguage('vi');
    });
    const forgotView = renderWithProviders(<ForgotPassword />, { path: '/forgot-password' });
    expect(screen.getByRole('heading', { name: 'Quên mật khẩu' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gửi mã xác thực' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Quay lại đăng nhập' })).toBeInTheDocument();
    forgotView.unmount();
  });

  it('renders AccountLayout and AccountProfilePage in Vietnamese', async () => {
    await act(async () => {
      await setAppLanguage('vi');
    });
    useSessionMock.mockReturnValue({ user: customerUser, status: 'authenticated' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ success: true, data: customerUser })),
    );

    const router = createMemoryRouter(
      [
        {
          path: '/account',
          element: <AccountLayout />,
          children: [{ index: true, element: <AccountProfilePage /> }],
        },
      ],
      { initialEntries: ['/account'] },
    );

    const view = render(
      <QueryClientProvider client={createTestQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    const nav = screen.getByRole('navigation', { name: 'Các mục tài khoản' });
    expect(within(nav).getByRole('link', { name: 'Hồ sơ' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Đơn đặt vé' })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Bảo mật' })).toBeInTheDocument();
    expect(await screen.findByText('Cập nhật thông tin cá nhân của bạn.')).toBeInTheDocument();
    expect(screen.getByText('Đã xác thực')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Họ và tên/)).toHaveValue('Nguyễn Văn An');
    expect(screen.getByLabelText(/^Số điện thoại/)).toHaveValue('0901234567');
    expect(screen.getByLabelText(/^Ngày sinh/)).toHaveValue('1998-05-10');
    expect(screen.getByRole('button', { name: 'Lưu' })).toBeInTheDocument();
    view.unmount();
  });

  it('renders guest lookup, electronic tickets, cancellation, refunds and status badges in Vietnamese', async () => {
    await act(async () => {
      await setAppLanguage('vi');
    });
    useSessionMock.mockReturnValue({ user: null, status: 'unauthenticated' });

    expect(getOrderStatusBadge('pending').label).toBe('Đang giữ ghế');
    expect(getOrderStatusBadge('pending_payment').label).toBe('Chờ thanh toán');
    expect(getOrderStatusBadge('paid').label).toBe('Đã thanh toán');
    expect(getOrderStatusBadge('expired').label).toBe('Hết hạn');
    expect(getOrderStatusBadge('cancelled').label).toBe('Đã hủy');

    expect(getTicketStatusMeta('issued').label).toBe('Hợp lệ');
    expect(getTicketStatusMeta('checked_in').label).toBe('Đã soát vé');
    expect(getTicketStatusMeta('cancelled').label).toBe('Đã hủy');

    const lookupView = renderWithProviders(<BookingLookupRequestStep onCodeRequested={vi.fn()} />);
    expect(screen.getByText('Tra cứu vé khách')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Tìm đơn đặt vé của bạn' })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Email đặt vé/)).toBeInTheDocument();
    expect(screen.getByLabelText('Mã đặt chỗ (không bắt buộc)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gửi mã xác thực' })).toBeInTheDocument();
    lookupView.unmount();

    const ticketsView = renderWithProviders(
      <ElectronicTicketsPanel
        orderId="ord-1"
        bookingCode="7KDM3RXN8T"
        orderStatus="paid"
        screening={{
          showtimeId: 'st-1',
          movieTitle: 'Dune: Part Two',
          cinemaName: 'CVA Sài Gòn',
          roomName: 'Phòng 1',
          startAt: '2026-12-30T13:00:00.000Z',
        }}
        ticketsIssuedAt="2026-12-27T10:00:00.000Z"
        tickets={[
          {
            ticketId: 't-1',
            seatLabel: 'H10',
            seatTypeCode: 'COUPLE',
            maxOccupancy: 2,
            status: 'issued',
            ticketCode: 'ABCDEFGHJKLMNPQR',
            qrPayload: 'ABCDEFGHJKLMNPQR',
            issuedAt: '2026-12-27T10:00:00.000Z',
          },
        ]}
        availableActions={['view_tickets', 'resend_tickets']}
        onResendTickets={vi.fn(async () => {})}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Vé điện tử' })).toBeInTheDocument();
    expect(screen.getByText('Hợp lệ')).toBeInTheDocument();
    expect(
      screen.getByText('Áp dụng cho 2 khách. Quét vé này một lần cho cả ghế.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Mã vé nhập tay')).toBeInTheDocument();
    expect(screen.getByText('Xuất trình mã QR này tại cổng soát vé')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gửi lại vé' })).toBeInTheDocument();
    ticketsView.unmount();

    const cancelRefundView = renderWithProviders(
      <>
        <OrderCancellationPanel
          orderId="ord-1"
          orderStatus="paid"
          version={1}
          cancellation={{
            allowed: true,
            reason: null,
            deadline: '2026-12-29T13:00:00.000Z',
            refundPercent: 80,
            refundAmount: 160_000,
          }}
          onOrderUpdated={vi.fn()}
        />
        <OrderRefundsPanel
          orderId="ord-1"
          refunds={[
            {
              refundId: 'ref-1',
              source: 'cancellation',
              status: 'awaiting_account',
              amount: 160_000,
              percent: 80,
              account: null,
              accountIssue: null,
              createdAt: '2026-12-27T11:00:00.000Z',
              completedAt: null,
            },
          ]}
          onOrderUpdated={vi.fn(async () => {})}
        />
      </>,
    );

    expect(screen.getByRole('heading', { name: 'Hủy đơn và hoàn tiền' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Hủy đơn và yêu cầu hoàn tiền' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Hoàn tiền' })).toBeInTheDocument();
    expect(screen.getByText('1 yêu cầu hoàn tiền')).toBeInTheDocument();
    expect(screen.getByText('Cần tài khoản nhận tiền')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Nhập tài khoản nhận tiền' }));
    expect(screen.getByLabelText(/^Ngân hàng hoặc ví/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Tên chủ tài khoản/)).toBeInTheDocument();
    cancelRefundView.unmount();
  });

  it('renders AI chat components and error messages in Vietnamese and switches live to English', async () => {
    await act(async () => {
      await setAppLanguage('vi');
    });

    expect(chatErrorMessage(new ApiError(429, 'TOO_MANY_REQUESTS', '', [], undefined, 42))).toBe(
      'Vui lòng đợi 42 giây trước khi hỏi tiếp.',
    );
    expect(
      chatErrorMessage(new ApiError(429, 'TOO_MANY_REQUESTS', '', [], undefined, 70_000)),
    ).toBe('Bạn đã hết lượt hỏi. Vui lòng thử lại sau 20 giờ.');
    expect(chatErrorMessage(new ApiError(503, 'SERVICE_UNAVAILABLE', ''))).toBe(
      'Trợ lý hiện không khả dụng. Vui lòng thử lại sau ít phút.',
    );

    const chatView = renderWithProviders(
      <>
        <ChatHeader subtitle={<ChatStatusLine waking={false} ready />}>
          <span />
        </ChatHeader>
        <ChatWelcome name="An" onPick={vi.fn()} />
        <ChatComposer busy={false} onSend={vi.fn()} onStop={vi.fn()} />
        <PriceCards
          prices={[
            {
              showtimeId: 'st-1',
              showtime: {
                id: 'st-1',
                startAt: '2099-12-30T14:00:00.000Z',
                endAt: '2099-12-30T16:30:00.000Z',
                salesOpenAt: '2026-01-01T00:00:00.000Z',
                orderCreationDeadline: '2099-12-30T13:55:00.000Z',
                version: { dimension: '2D', experience: 'IMAX' },
                movie: {
                  id: 'm1',
                  slug: 'dune',
                  title: 'Dune',
                  posterUrl: null,
                  ageRating: 'T13',
                },
                cinema: { id: 'c1', name: 'CVA Sài Gòn' },
              },
              prices: [
                { seatTypeCode: 'STANDARD', amount: 85_000 },
                { seatTypeCode: 'VIP', amount: 110_000 },
                { seatTypeCode: 'COUPLE', amount: 200_000 },
              ],
            },
          ]}
        />
      </>,
    );

    expect(screen.getByRole('heading', { name: 'Trợ lý CVA' })).toBeInTheDocument();
    expect(screen.getByText('Trực tuyến')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Chào An, hôm nay bạn muốn xem phim gì?' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hôm nay có phim gì?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Có những rạp nào?' })).toBeInTheDocument();
    expect(screen.getByLabelText('Câu hỏi của bạn')).toHaveAttribute(
      'placeholder',
      'Hỏi về phim hoặc suất chiếu',
    );
    expect(screen.getByText('Trợ lý có thể mắc sai sót.')).toBeInTheDocument();
    expect(screen.getByText('Ghế thường')).toBeInTheDocument();
    expect(screen.getByText('Ghế VIP')).toBeInTheDocument();
    expect(screen.getByText('Ghế đôi')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Chọn ghế' })).toBeInTheDocument();

    await act(async () => {
      await setAppLanguage('en');
    });

    expect(screen.getByRole('heading', { name: 'CVA Assistant' })).toBeInTheDocument();
    expect(screen.getByText('Online')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Hi An, what are you watching next?' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Which cinemas are available?' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Standard seat')).toBeInTheDocument();
    expect(screen.getByText('VIP seat')).toBeInTheDocument();
    expect(screen.getByText('Couple seat')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Choose seats' })).toBeInTheDocument();
    chatView.unmount();

    await act(async () => {
      await setAppLanguage('vi');
    });
    const signInView = renderWithProviders(<ChatSignIn onClose={vi.fn()} />);
    expect(
      screen.getByRole('heading', { name: 'Buổi xem phim của bạn bắt đầu từ đây' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Đăng nhập để chat' })).toBeInTheDocument();
    signInView.unmount();
  });
});
