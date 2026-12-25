import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BatchReview } from '@/features/showtimes-admin/batch-review';
import { createTestQueryClient } from '../../render';
import { jsonResponse, makeSchedule, stubFetch } from './showtimes-admin.mocks';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function renderReview(props: {
  action: 'create' | 'publish' | 'cancel' | 'delete';
  rows: ReturnType<typeof makeSchedule>[];
  complete?: () => void;
  reload?: () => Promise<ReturnType<typeof makeSchedule>[]>;
}) {
  const client = createTestQueryClient();
  const complete = props.complete ?? vi.fn();
  const reload = props.reload ?? vi.fn(async () => props.rows);
  render(
    <QueryClientProvider client={client}>
      <BatchReview
        action={props.action}
        rows={props.rows}
        saved={[]}
        close={vi.fn()}
        complete={complete}
        reload={reload}
        remove={vi.fn()}
      />
    </QueryClientProvider>,
  );
  return { complete, reload };
}

describe('BatchReview', () => {
  afterEach(() => vi.restoreAllMocks());

  const futureStart = new Date(Date.now() + 2 * 86_400_000);
  futureStart.setUTCMinutes(0, 0, 0);
  const futureEnd = new Date(futureStart.getTime() + 130 * 60_000);
  const futureBlocked = new Date(futureEnd.getTime() + 15 * 60_000);
  const draft = makeSchedule({
    id: '11111111-1111-4111-8111-111111111111',
    status: 'draft',
    phase: 'draft',
    startAt: futureStart.toISOString(),
    endAt: futureEnd.toISOString(),
    blockedUntil: futureBlocked.toISOString(),
    salesOpenAt: null,
  });
  const published = makeSchedule({
    id: '22222222-2222-4222-8222-222222222222',
    status: 'published',
    phase: 'scheduled',
    startAt: futureStart.toISOString(),
    endAt: futureEnd.toISOString(),
    blockedUntil: futureBlocked.toISOString(),
    salesOpenAt: null,
  });

  it('calls createShowtimes and completes on success without simulated dropdown', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        'POST /api/v1/admin/showtimes/bulk': () =>
          jsonResponse(
            {
              success: true,
              data: { ids: [draft.id] },
              timestamp: new Date().toISOString(),
            },
            201,
          ),
      }),
    );
    const { complete } = renderReview({ action: 'create', rows: [draft] });
    expect(screen.queryByLabelText('Simulated response')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Confirm create drafts' }));
    await waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
  });

  it('maps 409 schedule conflict errors on bulk create', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        'POST /api/v1/admin/showtimes/bulk': () =>
          jsonResponse(
            {
              success: false,
              code: 'SHOWTIME.SCHEDULE_CONFLICT',
              message: 'Room is occupied during this time.',
              errors: [
                {
                  field: 'items.0.startAt',
                  code: 'SHOWTIME.SCHEDULE_CONFLICT',
                  message: 'Room is occupied during this time.',
                },
              ],
              timestamp: new Date().toISOString(),
            },
            409,
          ),
      }),
    );
    const { complete } = renderReview({ action: 'create', rows: [draft] });

    fireEvent.click(screen.getByRole('button', { name: 'Confirm create drafts' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No screenings changed. This room is already booked at this time (including cleanup). Choose another time or room.',
    );
    expect(complete).not.toHaveBeenCalled();
  });

  it('maps 409 has bookings errors on bulk cancel', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        'POST /api/v1/admin/showtimes/bulk/cancel': () =>
          jsonResponse(
            {
              success: false,
              code: 'SHOWTIME.HAS_BOOKINGS',
              message: 'Seats are held or sold for this screening.',
              errors: [
                {
                  field: 'ids.0',
                  resourceId: published.id,
                  code: 'SHOWTIME.HAS_BOOKINGS',
                  message: 'Seats are held or sold for this screening.',
                },
              ],
              timestamp: new Date().toISOString(),
            },
            409,
          ),
      }),
    );
    renderReview({ action: 'cancel', rows: [published] });

    fireEvent.change(screen.getByLabelText('Reason'), {
      target: { value: 'Projector maintenance' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm cancel screenings' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No screenings changed. This screening has sold or held seats and cannot be cancelled.',
    );
  });

  it('maps 422 missing price errors on bulk publish', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        'POST /api/v1/admin/showtimes/bulk/publish': () =>
          jsonResponse(
            {
              success: false,
              code: 'SHOWTIME.MISSING_PRICE',
              message: 'No active price list covers this screening.',
              errors: [
                {
                  field: 'ids.0',
                  resourceId: draft.id,
                  code: 'SHOWTIME.MISSING_PRICE',
                  message: 'No active price list covers this screening.',
                },
              ],
              timestamp: new Date().toISOString(),
            },
            422,
          ),
      }),
    );
    renderReview({ action: 'publish', rows: [draft] });

    fireEvent.click(screen.getByRole('button', { name: 'Confirm publish' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No screenings changed. No base price covers this screening. Set up a price list before publishing.',
    );
  });

  it('requires reloading schedule after a lost response', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const reload = vi.fn(async () => [draft]);
    renderReview({ action: 'delete', rows: [draft], reload });

    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Result unknown. Reload the schedule before trying again.',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reload schedule' }));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Schedule reloaded. Check each screening before retrying.',
    );
  });

  it('marks rows as already created after reloading a lost create response', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const createdOnServer = makeSchedule({
      ...draft,
      id: '33333333-3333-4333-8333-333333333333',
    });
    const reload = vi.fn(async () => [createdOnServer]);
    renderReview({ action: 'create', rows: [draft], reload });

    fireEvent.click(screen.getByRole('button', { name: 'Confirm create drafts' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Result unknown. Reload the schedule before trying again.',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reload schedule' }));
    expect(await screen.findByText(/Already created/i)).toBeInTheDocument();
    expect(screen.queryByText(/occupies this room/i)).not.toBeInTheDocument();
  });
});
