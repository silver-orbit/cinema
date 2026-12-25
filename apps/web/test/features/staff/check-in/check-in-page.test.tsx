import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScannedTicketDto, VerifyTicketDto } from '@/api/generated/model';
import { useSession, type SessionUser } from '@/features/auth/session';
import { CheckInPage } from '@/features/staff/check-in/check-in-page';
import {
  CameraError,
  createScanner,
  isBarcodeDetectorSupported,
  type ScannerCallbacks,
} from '@/features/staff/check-in/scanner';
import { renderWithProviders } from '../../../render';
import {
  adminUser,
  cinemaAdmin,
  err,
  makeSchedule,
  jsonResponse,
  page,
  staffUser,
  stubFetch,
} from '../../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({ useSession: vi.fn(), signOut: vi.fn() }));
vi.mock('@/features/staff/check-in/scanner', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createScanner: vi.fn(),
  isBarcodeDetectorSupported: vi.fn(),
}));

const ok = (data: unknown) => jsonResponse({ success: true, data, message: 'OK', timestamp: '' });
const CODE = 'K7M2P9XQ4TBCDEFG';
const ticket: ScannedTicketDto = {
  ticketId: '0d9f7e1c-8f0e-4b41-9a37-0c2f7f0d1a11',
  ticketCodeSuffix: 'DEFG',
  seatLabel: 'D5',
  seatTypeCode: 'COUPLE',
  maxOccupancy: 2,
  screening: {
    showtimeId: '33333333-3333-4333-8333-333333333333',
    movieTitle: 'Stellar Odyssey',
    cinemaName: 'Cinema Q1',
    roomName: 'Room 2',
    startAt: '2026-12-20T12:30:00.000Z',
  },
};
const verified = (overrides: Partial<VerifyTicketDto> = {}): VerifyTicketDto => ({
  result: 'valid',
  ticket,
  checkedInAt: null,
  ...overrides,
});

const start = vi.fn<() => Promise<void>>();
const stop = vi.fn();
const verify = vi.fn<(init?: RequestInit) => Response | Promise<Response>>();
const checkIn = vi.fn<(init?: RequestInit) => Response | Promise<Response>>();
let camera: ScannerCallbacks;

const bodies = (handler: typeof verify) =>
  handler.mock.calls.map(([init]) => JSON.parse(String(init?.body)) as unknown);

function renderPage(user: SessionUser = staffUser, path = '/staff/check-in') {
  vi.mocked(useSession).mockReturnValue({ user, status: 'authenticated' });
  return renderWithProviders(<CheckInPage />, { path });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-20T12:00:00.000Z') });
  start.mockResolvedValue(undefined);
  verify.mockImplementation(() => ok(verified()));
  checkIn.mockImplementation(() =>
    ok({
      ticketId: ticket.ticketId,
      status: 'checked_in',
      checkedInAt: '2026-12-20T12:00:00.000Z',
      checkedInBy: { id: 'u-1', fullName: 'Le Thi Hoa' },
    }),
  );
  vi.mocked(isBarcodeDetectorSupported).mockReturnValue(true);
  vi.mocked(createScanner).mockImplementation((_video, callbacks) => {
    camera = callbacks;
    return { start, stop };
  });
  vi.stubGlobal(
    'fetch',
    stubFetch({
      '/api/v1/admin/cinemas': () => page([cinemaAdmin]),
      '/api/v1/admin/showtimes': () => page([makeSchedule({ status: 'published' })]),
      'POST /api/v1/admin/tickets/verify': (init) => verify(init),
      [`POST /api/v1/admin/tickets/${ticket.ticketId}/check-in`]: (init) => checkIn(init),
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const outcome = (name: string) => screen.findByRole('heading', { name });

describe('CheckInPage', () => {
  it('admits a guest only after staff confirm and the server answers', async () => {
    renderPage();
    camera.onCode(CODE);
    await outcome('Valid ticket');
    expect(screen.getByText('2 people')).toBeInTheDocument();
    expect(checkIn).not.toHaveBeenCalled();

    click('Check in');
    await outcome('Checked in');
    expect(bodies(verify)).toEqual([{ code: CODE }]);
    expect(checkIn).toHaveBeenCalledTimes(1);
  });

  it('reads a code once while it stays in view, and the next guest right away', async () => {
    renderPage();
    camera.onCode(CODE);
    camera.onCode(CODE);
    await outcome('Valid ticket');
    camera.onCode('NEXTGUEST');
    expect(verify).toHaveBeenCalledTimes(1);

    click('Scan next ticket');
    camera.onCode(CODE);
    expect(verify).toHaveBeenCalledTimes(1);
    camera.onCode('NEXTGUEST');
    await outcome('Valid ticket');
    expect(verify).toHaveBeenCalledTimes(2);

    click('Scan next ticket');
    vi.setSystemTime(Date.now() + 3_001);
    camera.onCode('NEXTGUEST');
    await outcome('Valid ticket');
    expect(verify).toHaveBeenCalledTimes(3);
    expect(createScanner).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['cancelled', 'Ticket cancelled', ticket],
    ['wrong_showtime', 'Wrong showtime', ticket],
    ['too_early', 'Too early', ticket],
    ['ended', 'Screening ended', ticket],
    ['not_a_ticket', 'Booking code, not a ticket', null],
    ['not_found', 'Ticket not found', null],
  ] as const)('refuses a %s result', async (result, title, scanned) => {
    verify.mockImplementation(() => ok(verified({ result, ticket: scanned })));
    renderPage();
    camera.onCode(CODE);
    await outcome(title);
    expect(screen.queryByRole('button', { name: 'Check in' })).not.toBeInTheDocument();
    expect(screen.queryAllByText('Stellar Odyssey')).toHaveLength(scanned ? 1 : 0);
  });

  it('verifies again when another device used the ticket first', async () => {
    verify
      .mockImplementationOnce(() => ok(verified()))
      .mockImplementationOnce(() =>
        ok(verified({ result: 'already_used', checkedInAt: '2026-12-20T11:58:00.000Z' })),
      );
    checkIn.mockImplementation(() => err(409, 'TICKET.ALREADY_USED', 'Used'));
    renderPage();
    camera.onCode(CODE);
    await outcome('Valid ticket');
    click('Check in');
    await outcome('Already checked in');
    expect(screen.getByText('18:58, 20/12/2026')).toBeInTheDocument();
  });

  it('never sends a check-in twice when the answer is lost', async () => {
    checkIn.mockRejectedValue(new TypeError('Failed to fetch'));
    renderPage();
    camera.onCode(CODE);
    await outcome('Valid ticket');
    click('Check in');
    await outcome('No response from server');
    expect(screen.getByText(/may already be checked in/)).toBeInTheDocument();

    click('Check again');
    await outcome('Valid ticket');
    expect(checkIn).toHaveBeenCalledTimes(1);
    expect(verify).toHaveBeenCalledTimes(2);
  });

  it('explains a rate limit and lets staff move on', async () => {
    verify.mockImplementation(() => err(429, 'TOO_MANY_REQUESTS', 'Slow down'));
    renderPage();
    camera.onCode(CODE);
    await outcome('Could not check this ticket');
    expect(screen.getByText(/Too many requests/)).toBeInTheDocument();
    click('Scan next ticket');
    expect(screen.queryByText(/Too many requests/)).not.toBeInTheDocument();
  });

  it('treats a long unrelated QR code as an unknown ticket without asking the server', async () => {
    renderPage();
    camera.onCode('x'.repeat(65));
    await outcome('Ticket not found');
    expect(verify).not.toHaveBeenCalled();
  });

  it('accepts a typed code and returns to the field for the next one', async () => {
    vi.mocked(isBarcodeDetectorSupported).mockReturnValue(false);
    renderPage();
    expect(screen.getByRole('status')).toHaveTextContent('This browser cannot scan QR codes.');
    const input = screen.getByRole('textbox', { name: 'Ticket code' });
    fireEvent.change(input, { target: { value: ' k7m2 p9xq-4tbc-defg ' } });
    click('Verify');
    await outcome('Valid ticket');
    expect(bodies(verify)).toEqual([{ code: 'k7m2 p9xq-4tbc-defg' }]);
    click('Scan next ticket');
    expect(input).toHaveFocus();
    expect(input).toHaveValue('');
  });

  it.each([
    ['is refused', () => start.mockRejectedValue(new CameraError('denied')), /access was denied/],
    ['is missing', () => start.mockRejectedValue(new CameraError('unavailable')), /No camera/],
  ])('falls back to typing when the camera %s', async (_, arrange, message) => {
    arrange();
    renderPage();
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Ticket code' })).toBeInTheDocument();
  });

  it('falls back to typing when frames cannot be read, and stops the camera', async () => {
    renderPage();
    camera.onBroken();
    expect(await screen.findByText(/cannot read QR codes/)).toBeInTheDocument();
    expect(stop).toHaveBeenCalled();
  });

  it('starts the camera once an admin picks a cinema', async () => {
    renderPage(adminUser);
    expect(createScanner).not.toHaveBeenCalled();
    const picker = screen.getByRole('combobox', { name: 'Working cinema' });
    await waitFor(() => expect(picker).toBeEnabled());
    fireEvent.keyDown(picker, { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: cinemaAdmin.name }));
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
  });

  it('reports showtimes that failed to load', async () => {
    vi.stubGlobal('fetch', stubFetch({ '/api/v1/admin/cinemas': () => page([cinemaAdmin]) }));
    renderPage();
    expect(await screen.findByText(/Could not load today's showtimes/)).toBeInTheDocument();
  });
});
