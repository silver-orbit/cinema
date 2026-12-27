import { REFUND_STATUSES } from '@repo/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminOrderDto, AdminOrderDtoTimelineItem } from '@/api/generated/model';
import { useSession } from '@/features/auth/session';
import { OrderDetailPage } from '@/features/orders-admin/order-detail-page';
import { i18n } from '@/i18n';
import { createTestQueryClient } from '../../render';
import { adminUser, jsonResponse } from '../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const useSessionMock = vi.mocked(useSession);

const ORDER_ID = '2f1d9f53-5b8a-4d38-9d1c-6f3f0c7b9e21';

function makeOrderDetail(overrides: Partial<AdminOrderDto> = {}): AdminOrderDto {
  return {
    orderId: ORDER_ID,
    bookingCode: 'K7M2P9XQ4T',
    status: 'paid',
    customerName: 'Nguyen Van An',
    customerEmailMasked: 'n***@gmail.com',
    isGuest: true,
    cinemaId: 'c0000000-0000-4000-8000-000000000001',
    cinemaName: 'CTS Nguyen Hue',
    roomName: 'Room 2',
    movieTitle: 'Stellar Odyssey',
    startAt: '2026-12-26T13:00:00.000Z',
    seatCount: 2,
    concessionCount: 1,
    totalAmount: 230000,
    createdAt: '2026-12-24T02:50:00.000Z',
    paidAt: '2026-12-24T02:54:00.000Z',
    items: [
      {
        kind: 'seat',
        seatId: '91c5b3de-44cc-4a1d-8d53-20f3a7a2f001',
        label: 'D5',
        quantity: 1,
        unitAmount: 150000,
        lineAmount: 150000,
        seatTypeCode: 'COUPLE',
        maxOccupancy: 2,
      },
      {
        kind: 'concession',
        concessionId: '91c5b3de-44cc-4a1d-8d53-20f3a7a2f002',
        label: 'Popcorn Combo',
        quantity: 1,
        unitAmount: 80000,
        lineAmount: 80000,
      },
    ],
    tickets: [
      {
        ticketId: '0d9f7e1c-8f0e-4b41-9a37-0c2f7f0d1a11',
        ticketCodeSuffix: 'DEFG',
        seatLabel: 'D5',
        status: 'checked_in',
        checkedInAt: '2026-12-26T12:31:05.000Z',
        checkedInBy: 'Le Thi Hoa',
      },
      {
        ticketId: '0d9f7e1c-8f0e-4b41-9a37-0c2f7f0d1a12',
        ticketCodeSuffix: 'HIJK',
        seatLabel: 'A1',
        status: 'issued',
        checkedInAt: null,
        checkedInBy: null,
      },
    ],
    concessionsCollectedAt: '2026-12-26T12:20:00.000Z',
    concessionsCollectedBy: 'Le Thi Hoa',
    cancelledAt: null,
    refunds: [],
    timeline: [
      { type: 'created', at: '2026-12-24T02:50:00.000Z', by: null },
      { type: 'paid', at: '2026-12-24T02:54:00.000Z', by: null },
      { type: 'concessions_collected', at: '2026-12-26T12:20:00.000Z', by: 'Le Thi Hoa' },
      { type: 'ticket_checked_in', at: '2026-12-26T12:31:05.000Z', by: 'Le Thi Hoa' },
    ],
    ...overrides,
  };
}

function renderDetail(orderId: string) {
  const router = createMemoryRouter([{ path: '/admin/orders/:id', element: <OrderDetailPage /> }], {
    initialEntries: [`/admin/orders/${orderId}`],
  });
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('OrderDetailPage', () => {
  it('shows scripts in the customer name and movie title as plain text', async () => {
    const customerName = '<script>alert("name")</script>';
    const movieTitle = '<script>alert("movie")</script>';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          success: true,
          data: makeOrderDetail({ customerName, movieTitle }),
          message: 'OK',
          timestamp: '2026-12-26T12:00:00.000Z',
        }),
      ),
    );

    const { container } = renderDetail(ORDER_ID);

    expect(await screen.findByText(customerName, { exact: false })).toBeInTheDocument();
    expect(screen.getByText(movieTitle, { exact: false })).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
  });

  it('distinguishes checked-in and not-checked-in tickets and omits ticket hand-over UI', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          success: true,
          data: makeOrderDetail(),
          message: 'OK',
          timestamp: '2026-12-26T12:00:00.000Z',
        }),
      ),
    );

    renderDetail(ORDER_ID);

    const ticketsTable = await screen.findByRole('table', { name: 'Order tickets' });
    expect(ticketsTable).toHaveTextContent('Checked in');
    expect(ticketsTable).toHaveTextContent('Not checked in');
    expect(ticketsTable).toHaveTextContent('…DEFG');
    expect(screen.queryByText(/Handed over/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Refund' })).not.toBeInTheDocument();
  });

  it('renders cancelled tickets, no-concessions state, and all REFUND_STATUSES from contracts', async () => {
    const detail = makeOrderDetail({
      status: 'cancelled',
      concessionCount: 0,
      concessionsCollectedAt: null,
      concessionsCollectedBy: null,
      cancelledAt: '2026-12-25T10:00:00.000Z',
      tickets: [
        {
          ticketId: '0d9f7e1c-8f0e-4b41-9a37-0c2f7f0d1a11',
          ticketCodeSuffix: 'DEFG',
          seatLabel: 'D5',
          status: 'cancelled',
          checkedInAt: null,
          checkedInBy: null,
        },
      ],
      refunds: REFUND_STATUSES.map((status, idx) => ({
        refundId: `6b0c2f0e-6a43-4a43-9d0a-0d5a3f1f7a1${idx}`,
        source: idx % 2 === 0 ? 'cancellation' : 'late_payment',
        status,
        amount: 100000 + idx * 10000,
      })),
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          success: true,
          data: detail,
          message: 'OK',
          timestamp: '2026-12-26T12:00:00.000Z',
        }),
      ),
    );

    renderDetail(ORDER_ID);

    expect(await screen.findByText('No concessions')).toBeInTheDocument();
    const ticketsTable = screen.getByRole('table', { name: 'Order tickets' });
    expect(ticketsTable).toHaveTextContent('Cancelled');

    const refundsTable = screen.getByRole('table', { name: 'Order refunds' });
    expect(refundsTable.querySelectorAll('tbody tr')).toHaveLength(REFUND_STATUSES.length);
    expect(refundsTable).toHaveTextContent('Cancellation refund');
    expect(refundsTable).toHaveTextContent('Late payment refund');
    expect(refundsTable).toHaveTextContent('Awaiting account');
    expect(refundsTable).toHaveTextContent('Requested');
    expect(refundsTable).toHaveTextContent('Processing');
    expect(refundsTable).toHaveTextContent('Succeeded');
    expect(refundsTable).toHaveTextContent('Failed');
    expect(refundsTable).not.toHaveTextContent('Completed');
  });

  it('renders unknown server timeline.type values without breaking the page', async () => {
    const base = makeOrderDetail();
    const unknownEvent = {
      type: 'manual_audit_note',
      at: '2026-12-24T12:00:00.000Z',
      by: 'Admin User',
    } as unknown as AdminOrderDtoTimelineItem;

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          success: true,
          data: { ...base, timeline: [...base.timeline, unknownEvent] },
          message: 'OK',
          timestamp: '2026-12-26T12:00:00.000Z',
        }),
      ),
    );

    renderDetail(ORDER_ID);
    expect(await screen.findByText('Manual audit note')).toBeInTheDocument();
  });

  it('shows Order not found on 404 ORDER.NOT_FOUND', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { success: false, code: 'ORDER.NOT_FOUND', message: 'Order not found' },
            404,
          ),
        ),
    );

    renderDetail('99999999-9999-4999-8999-999999999999');
    expect(await screen.findByText('Order not found')).toBeInTheDocument();
  });

  it('shows an error alert on server failure and recovers on Try again', async () => {
    let failedOnce = false;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => {
        if (!failedOnce) {
          failedOnce = true;
          return Promise.resolve(
            jsonResponse(
              { success: false, code: 'INTERNAL_ERROR', message: 'Order lookup failed' },
              500,
            ),
          );
        }
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: makeOrderDetail(),
            message: 'OK',
            timestamp: '2026-12-26T12:00:00.000Z',
          }),
        );
      }),
    );

    renderDetail(ORDER_ID);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: /Order K7M2P9XQ4T/ })).toBeInTheDocument();
  });

  it('shows status and ticket labels in Vietnamese', async () => {
    await i18n.changeLanguage('vi');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          success: true,
          data: makeOrderDetail(),
          message: 'OK',
          timestamp: '2026-12-26T12:00:00.000Z',
        }),
      ),
    );
    renderDetail(ORDER_ID);

    const ticketsTable = await screen.findByRole('table', { name: 'Vé của đơn hàng' });
    expect(ticketsTable).toHaveTextContent('Chưa soát vé');
    expect(screen.getByRole('heading', { name: 'Đơn hàng K7M2P9XQ4T' })).toBeInTheDocument();
    expect(screen.getAllByText('Đã thanh toán').length).toBeGreaterThan(0);
  });
});
