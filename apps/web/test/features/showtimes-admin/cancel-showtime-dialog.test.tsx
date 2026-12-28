import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShowtimeAdmin } from '@/api/generated/model';
import { CancelShowtimeDialog } from '@/features/showtimes-admin/cancel-showtime-dialog';
import { createTestQueryClient } from '../../render';
import { calls, jsonResponse, makeSchedule, SHOWTIME_ID, stubFetch } from './showtimes-admin.mocks';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const ST_URL = `/api/v1/admin/showtimes/${SHOWTIME_ID}`;
const showtime = makeSchedule({ status: 'published', phase: 'scheduled' }) as ShowtimeAdmin;

function renderDialog(onOpenChange = vi.fn()) {
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <CancelShowtimeDialog open showtime={showtime} onOpenChange={onOpenChange} />
    </QueryClientProvider>,
  );
  return onOpenChange;
}

const confirm = () =>
  within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel screening' });

beforeEach(() => {
  calls.length = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('CancelShowtimeDialog', () => {
  it('explains that screenings with sold or held seats cannot be cancelled', async () => {
    renderDialog();
    expect(
      await screen.findByText(/Screenings with sold or held seats cannot be cancelled\./),
    ).toBeInTheDocument();
    expect(screen.queryByText(/refund/i)).not.toBeInTheDocument();
  });

  it('sends the cancel request and closes on success', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        [`POST ${ST_URL}/cancel`]: () =>
          jsonResponse({ success: true, data: { ...showtime, status: 'cancelled' } }),
      }),
    );
    const onOpenChange = renderDialog();
    fireEvent.click(confirm());
    await waitFor(() =>
      expect(calls.filter((c) => c.method === 'POST' && c.url === `${ST_URL}/cancel`)).toHaveLength(
        1,
      ),
    );
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('Keep screening closes without a request', async () => {
    vi.stubGlobal('fetch', stubFetch({}));
    const onOpenChange = renderDialog();
    fireEvent.click(await screen.findByRole('button', { name: 'Keep screening' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(calls.filter((c) => c.url.endsWith('/cancel'))).toHaveLength(0);
  });

  it.each([
    ['SHOWTIME.HAS_BOOKINGS', 'This screening has sold or held seats and cannot be cancelled.'],
    [
      'SHOWTIME.ALREADY_STARTED',
      'The screening has already started and can no longer be cancelled.',
    ],
    ['SHOWTIME.INVALID_STATUS', 'That action is not allowed while the screening has this status.'],
  ])('on %s: keeps the dialog open and preserves the entered reason', async (code, message) => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        [`POST ${ST_URL}/cancel`]: () =>
          jsonResponse({ success: false, code, message: 'server error' }, 409),
      }),
    );
    const onOpenChange = renderDialog();

    fireEvent.change(screen.getByLabelText('Note (optional)'), {
      target: { value: 'Bulb burned out' },
    });
    fireEvent.click(confirm());

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByLabelText('Note (optional)')).toHaveValue('Bulb burned out');
    expect(screen.getByRole('combobox', { name: 'Reason' })).toHaveTextContent('Projector failure');
  });
});
