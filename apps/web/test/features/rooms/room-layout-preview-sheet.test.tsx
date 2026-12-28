import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  RoomLayoutSummaryStatus,
  RoomStatus,
  type Room,
  type RoomLayoutSummary,
} from '@/api/generated/model';
import { RoomLayoutPreviewSheet } from '@/features/rooms/room-layout-preview-sheet';

const room: Room = {
  id: 'r1',
  cinemaId: 'c1',
  code: 'S1',
  name: 'Screen 1',
  experiences: ['STANDARD'],
  supports3D: false,
  status: RoomStatus.active,
  sellable: true,
  publishedLayout: { layoutId: 'l2', version: 2, seatCount: 2, capacity: 2 },
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

const versions: RoomLayoutSummary[] = [
  {
    id: 'l2',
    roomId: 'r1',
    version: 2,
    status: RoomLayoutSummaryStatus.published,
    publishedAt: '2026-12-05T00:00:00Z',
    createdAt: '2026-12-05T00:00:00Z',
    updatedAt: '2026-12-05T00:00:00Z',
    gridRows: 1,
    gridCols: 3,
    seatCount: 2,
    capacity: 2,
  },
  {
    id: 'l1',
    roomId: 'r1',
    version: 1,
    status: RoomLayoutSummaryStatus.retired,
    publishedAt: '2026-12-01T00:00:00Z',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    gridRows: 1,
    gridCols: 3,
    seatCount: 1,
    capacity: 1,
  },
];

const layouts: Record<string, unknown> = {
  l1: {
    ...versions[1],
    seats: [
      {
        id: 's1',
        x: 0,
        y: 0,
        width: 1,
        seatTypeCode: 'VIP',
        maxOccupancy: 1,
        rowLabel: 'A',
        columnNumber: 1,
        seatCode: 'A1',
        status: 'active',
      },
    ],
  },
  l2: {
    ...versions[0],
    seats: [
      {
        id: 's2',
        x: 0,
        y: 0,
        width: 2,
        seatTypeCode: 'NORMAL',
        maxOccupancy: 2,
        rowLabel: 'A',
        columnNumber: 1,
        seatCode: 'C1',
        status: 'active',
      },
    ],
  },
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function stubFetch() {
  return vi.fn().mockImplementation((url: string) => {
    const u = new URL(url, 'http://localhost').pathname;
    if (u === '/api/v1/admin/rooms/r1/layouts') {
      return Promise.resolve(jsonResponse({ success: true, data: versions }));
    }
    if (u === '/api/v1/admin/room-layouts/l1') {
      return Promise.resolve(jsonResponse({ success: true, data: layouts.l1 }));
    }
    if (u === '/api/v1/admin/room-layouts/l2') {
      return Promise.resolve(jsonResponse({ success: true, data: layouts.l2 }));
    }
    return Promise.resolve(jsonResponse({ success: false, message: '?' }, 404));
  });
}

function renderSheet() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RoomLayoutPreviewSheet room={room} open onOpenChange={() => {}} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('RoomLayoutPreviewSheet', () => {
  it('defaults to the published version and switches to render a different version', async () => {
    const fetchMock = stubFetch();
    vi.stubGlobal('fetch', fetchMock);

    renderSheet();

    // v2 (published, default) renders its C1 seat
    expect(await screen.findByText('C1')).toBeInTheDocument();
    const v1 = screen.getByRole('button', { name: /v1/ });
    fireEvent.click(v1);

    // v1 renders its A1 seat instead
    expect(await screen.findByText('A1')).toBeInTheDocument();
    expect(screen.queryByText('C1')).not.toBeInTheDocument();
    expect(screen.getByRole('grid')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => String(u) === '/api/v1/admin/room-layouts/l1')).toBe(
      true,
    );
  });

  it('shows empty state when there are no versions', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ success: true, data: [] })));

    renderSheet();
    expect(await screen.findByText('No layout versions yet.')).toBeInTheDocument();
  });
});
