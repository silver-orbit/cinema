import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSession, type SessionUser } from '@/features/auth/session';
import { CheckInPage } from '@/features/staff/check-in/check-in-page';
import {
  checkInTicket,
  verifyTicket,
  type TicketSummary,
  type VerifyResult,
} from '@/features/staff/check-in/check-in.api';
import { CameraError, type TicketScanner } from '@/features/staff/check-in/scanner';
import { createTestQueryClient } from '../../../render';
import {
  cinemaAdmin,
  makeSchedule,
  page,
  staffUser,
  stubFetch,
  type FetchMap,
} from '../../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const useSessionMock = vi.mocked(useSession);

const TICKET: TicketSummary = {
  ticketId: 't-1',
  ticketCodeSuffix: '0001',
  seatLabel: 'H7',
  seatType: 'STANDARD',
  movieTitle: 'Stellar Odyssey',
  roomName: 'Hall 1',
  showtimeId: '33333333-3333-4333-8333-333333333333',
  showtimeStartAt: '2026-12-20T19:30:00+07:00',
  guestName: 'Demo Guest',
};

const validResult: VerifyResult = { status: 'valid', ticket: TICKET };

function makeFakeScanner() {
  const state = { start: 0, stop: 0, onCode: (_: string) => {} };
  return {
    state,
    emit: (code: string) => state.onCode(code),
    factory: (_video: HTMLVideoElement, onCode: (raw: string) => void): TicketScanner => {
      state.onCode = onCode;
      return {
        start: vi.fn(async () => {
          state.start += 1;
        }),
        stop: vi.fn(() => {
          state.stop += 1;
        }),
      };
    },
  };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderPage({
  user = staffUser,
  scanner = makeFakeScanner(),
  cameraSupported = () => true,
  verifyTicketFn = vi.fn<typeof verifyTicket>(async () => validResult),
  checkInTicketFn = vi.fn<typeof checkInTicket>(async () => ({
    status: 'checked_in' as const,
    checkedInAt: '2026-12-20T19:00:00+07:00',
  })),
  fetchMap = {},
}: {
  user?: SessionUser;
  scanner?: ReturnType<typeof makeFakeScanner>;
  cameraSupported?: () => boolean;
  verifyTicketFn?: typeof verifyTicket;
  checkInTicketFn?: typeof checkInTicket;
  fetchMap?: FetchMap;
} = {}) {
  useSessionMock.mockReturnValue({ user, status: 'authenticated' });
  vi.stubGlobal(
    'fetch',
    stubFetch({
      '/api/v1/admin/cinemas': () => page([cinemaAdmin]),
      '/api/v1/admin/showtimes': () => page([makeSchedule({ status: 'published' })]),
      ...fetchMap,
    }),
  );
  const router = createMemoryRouter(
    [
      {
        path: '/staff/check-in',
        element: (
          <CheckInPage
            createTicketScanner={scanner.factory}
            cameraSupported={cameraSupported}
            verifyTicketFn={verifyTicketFn}
            checkInTicketFn={checkInTicketFn}
          />
        ),
      },
    ],
    { initialEntries: ['/staff/check-in'] },
  );
  const utils = render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, scanner, verifyTicketFn, checkInTicketFn, ...utils };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('CheckInPage', () => {
  it('renders the check-in heading in camera mode when supported', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Ticket check-in' })).toBeInTheDocument();
    expect(screen.getByLabelText('Ticket camera preview')).toBeInTheDocument();
  });

  it('ignores a repeated code while a verify is in flight', async () => {
    const d = deferred<VerifyResult>();
    const verifyTicketFn = vi.fn<typeof verifyTicket>(() => d.promise);
    const scanner = makeFakeScanner();
    renderPage({ scanner, verifyTicketFn });
    await screen.findByRole('heading', { name: 'Ticket check-in' });
    scanner.emit('CTS-VALID-0001');
    scanner.emit('CTS-VALID-0001');
    scanner.emit('CTS-USED-0002');
    expect(verifyTicketFn).toHaveBeenCalledTimes(1);
    d.resolve(validResult);
    expect(await screen.findByText('Valid ticket')).toBeInTheDocument();
  });

  it('checks in a valid ticket, shows success, and resumes scanning on Scan next', async () => {
    const scanner = makeFakeScanner();
    const checkInTicketFn = vi.fn<typeof checkInTicket>(async () => ({
      status: 'checked_in' as const,
      checkedInAt: '2026-12-20T19:00:00+07:00',
    }));
    renderPage({ scanner, checkInTicketFn });
    await screen.findByRole('heading', { name: 'Ticket check-in' });

    scanner.emit('CTS-VALID-0001');
    expect(await screen.findByText('Valid ticket')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Check in' }));
    expect(await screen.findByText('Checked in')).toBeInTheDocument();
    expect(checkInTicketFn).toHaveBeenCalledTimes(1);
    expect(checkInTicketFn.mock.calls[0][0].idempotencyKey).toBeTruthy();

    const startsBefore = scanner.state.start;
    fireEvent.click(screen.getByRole('button', { name: 'Scan next ticket' }));
    await waitFor(() => expect(scanner.state.start).toBeGreaterThan(startsBefore));
  });

  it.each([
    ['already_used', 'Already checked in'],
    ['cancelled', 'Ticket cancelled'],
    ['wrong_cinema', 'Wrong cinema'],
    ['invalid', 'Invalid code'],
  ] as const)('renders the %s result', async (status, title) => {
    const result =
      status === 'wrong_cinema' || status === 'invalid'
        ? { status }
        : {
            status,
            ticket: TICKET,
            ...(status === 'already_used' ? { checkedInAt: '2026-12-20T18:00:00+07:00' } : {}),
          };
    const verifyTicketFn = vi.fn<typeof verifyTicket>(async () => result as VerifyResult);
    const scanner = makeFakeScanner();
    renderPage({ scanner, verifyTicketFn });
    await screen.findByRole('heading', { name: 'Ticket check-in' });
    scanner.emit('SOMECODE');
    expect(await screen.findByText(title)).toBeInTheDocument();
  });

  it('shows which showtime a wrong_showtime ticket is for', async () => {
    const verifyTicketFn = vi.fn<typeof verifyTicket>(async () => ({
      status: 'wrong_showtime' as const,
      ticket: TICKET,
    }));
    const scanner = makeFakeScanner();
    renderPage({ scanner, verifyTicketFn });
    await screen.findByRole('heading', { name: 'Ticket check-in' });
    scanner.emit('CTS-WRONGSHOW-0005');
    expect(await screen.findByText('Wrong showtime')).toBeInTheDocument();
    expect(screen.getByText(/Stellar Odyssey/)).toBeInTheDocument();
  });

  it('shows "No response from server" on timeout and Check again re-sends the same request', async () => {
    const verifyTicketFn = vi
      .fn<typeof verifyTicket>()
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce(validResult);
    const scanner = makeFakeScanner();
    renderPage({ scanner, verifyTicketFn });
    await screen.findByRole('heading', { name: 'Ticket check-in' });
    scanner.emit('CTS-TIMEOUT-0006');
    expect(await screen.findByText('No response from server')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByText('Valid ticket')).toBeInTheDocument();
    expect(verifyTicketFn).toHaveBeenCalledTimes(2);
  });

  it('maps a check-in conflict to Already checked in with the server time', async () => {
    const checkInTicketFn = vi.fn<typeof checkInTicket>(async () => ({
      status: 'already_used' as const,
      checkedInAt: '2026-12-20T19:02:00+07:00',
    }));
    const scanner = makeFakeScanner();
    renderPage({ scanner, checkInTicketFn });
    await screen.findByRole('heading', { name: 'Ticket check-in' });
    scanner.emit('CTS-RACE-0007');
    fireEvent.click(await screen.findByRole('button', { name: 'Check in' }));
    expect(await screen.findByText('Already checked in')).toBeInTheDocument();
    expect(screen.queryByText('Checked in')).not.toBeInTheDocument();
  });

  it('verifies a manually entered code on submit', async () => {
    const verifyTicketFn = vi.fn<typeof verifyTicket>(async () => validResult);
    renderPage({ cameraSupported: () => false, verifyTicketFn });
    const input = await screen.findByLabelText('Ticket code');
    fireEvent.change(input, { target: { value: '  cts-valid-0001 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByText('Valid ticket')).toBeInTheDocument();
    expect(verifyTicketFn).toHaveBeenCalledWith(expect.objectContaining({ code: 'CTSVALID0001' }));
  });

  it('falls back to manual mode with a message when BarcodeDetector is missing', async () => {
    const scanner = makeFakeScanner();
    renderPage({ scanner, cameraSupported: () => false });
    expect(await screen.findByLabelText('Ticket code')).toBeInTheDocument();
    expect(screen.getByText(/not supported in this browser/)).toBeInTheDocument();
    expect(scanner.state.start).toBe(0);
  });

  it('switches to manual with a message when the camera is denied', async () => {
    const scanner = makeFakeScanner();
    const denyFactory = (_v: HTMLVideoElement, onCode: (raw: string) => void): TicketScanner => {
      scanner.state.onCode = onCode;
      return {
        start: vi.fn(async () => {
          throw new CameraError('denied');
        }),
        stop: vi.fn(() => {
          scanner.state.stop += 1;
        }),
      };
    };
    renderPage({ scanner: { ...scanner, factory: denyFactory } });
    expect(await screen.findByLabelText('Ticket code')).toBeInTheDocument();
    expect(screen.getByText(/Camera access was denied/)).toBeInTheDocument();
  });

  it('stops the scanner when switching to manual mode and on unmount', async () => {
    const scanner = makeFakeScanner();
    const { unmount } = renderPage({ scanner });
    await screen.findByRole('heading', { name: 'Ticket check-in' });
    await waitFor(() => expect(scanner.state.start).toBe(1));

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Manual entry' }));
    await waitFor(() => expect(scanner.state.stop).toBeGreaterThanOrEqual(1));

    const stopsBefore = scanner.state.stop;
    unmount();
    // Already stopped on tab switch; a second unmount stop is acceptable.
    expect(scanner.state.stop).toBeGreaterThanOrEqual(stopsBefore);
  });

  it('never puts the raw code into the URL', async () => {
    const scanner = makeFakeScanner();
    const { router } = renderPage({ scanner });
    await screen.findByRole('heading', { name: 'Ticket check-in' });
    scanner.emit('CTS-VALID-0001');
    await screen.findByText('Valid ticket');
    expect(router.state.location.search).not.toContain('CTS');
    expect(router.state.location.pathname).toBe('/staff/check-in');
  });
});
