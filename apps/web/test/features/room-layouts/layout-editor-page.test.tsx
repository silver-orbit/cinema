import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/features/auth/session';
import { useSession } from '@/features/auth/session';
import { LayoutEditorPage } from '@/features/room-layouts/layout-editor-page';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const useSessionMock = vi.mocked(useSession);
const toastMock = vi.mocked(toast);

const adminUser: SessionUser = {
  id: 'u1',
  email: 'admin@example.com',
  fullName: 'Admin',
  phone: null,
  dateOfBirth: null,
  role: 'admin',
  cinemaId: null,
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00Z',
};

const staffUser: SessionUser = { ...adminUser, role: 'staff' };

const seatTypes = [
  {
    code: 'STANDARD',
    name: 'Standard',
    width: 1,
    maxOccupancy: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    code: 'VIP',
    name: 'VIP',
    width: 1,
    maxOccupancy: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    code: 'COUPLE',
    name: 'Couple',
    width: 2,
    maxOccupancy: 2,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

const room = {
  id: 'r1',
  name: 'Room 1',
  cinemaId: 'c1',
  status: 'active',
  publishedLayout: null as null | {
    layoutId: string;
    version: number;
    seatCount: number;
    capacity: number;
  },
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const draftSeat = {
  id: 's1',
  x: 0,
  y: 0,
  width: 1,
  maxOccupancy: 1,
  seatTypeCode: 'STANDARD',
  rowLabel: 'A',
  columnNumber: 1,
  seatCode: 'A1',
  status: 'active',
};

const draft = {
  id: 'd1',
  roomId: 'r1',
  gridRows: 3,
  gridCols: 4,
  seatCount: 1,
  capacity: 1,
  version: 2,
  status: 'draft',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
  seats: [draftSeat],
};

const published = {
  id: 'pub1',
  roomId: 'r1',
  gridRows: 3,
  gridCols: 4,
  seatCount: 2,
  capacity: 2,
  version: 1,
  status: 'published',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  seats: [draftSeat, { ...draftSeat, id: 's2', x: 1, seatCode: 'A2', columnNumber: 2 }],
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const ok = (data: unknown, status = 200) =>
  jsonResponse({ success: true, data, message: '', timestamp: '' }, status);

const seatTypesPage = () =>
  jsonResponse({
    success: true,
    data: seatTypes,
    meta: {
      total: 3,
      page: 1,
      limit: 100,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  });

function mockApi(
  overrides: {
    room?: typeof room;
    draft?: typeof draft | null;
    published?: typeof published | null;
    onRequest?: (url: string, init?: RequestInit) => Response | Promise<Response> | undefined;
  } = {},
) {
  const draftValue = overrides.draft !== undefined ? overrides.draft : draft;
  const roomValue = overrides.room ?? room;
  const publishedValue = overrides.published !== undefined ? overrides.published : published;
  const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
    const custom = overrides.onRequest?.(input, init);
    if (custom) return Promise.resolve(custom);
    const method = (init?.method ?? 'GET').toUpperCase();
    if (input.includes('/layout-draft/publish')) {
      return Promise.resolve(ok(publishedValue));
    }
    if (input.includes('/layout-draft')) {
      if (method === 'PUT') {
        return Promise.resolve(ok({ ...draft, version: draft.version + 1 }));
      }
      return Promise.resolve(ok({ draft: draftValue }));
    }
    if (input.includes('/room-layouts/')) {
      return Promise.resolve(ok(publishedValue));
    }
    if (input.includes('/rooms/')) {
      return Promise.resolve(ok(roomValue));
    }
    if (input.includes('/seat-types')) {
      return Promise.resolve(seatTypesPage());
    }
    return Promise.resolve(ok(null, 404));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderPage(role: 'admin' | 'staff' = 'admin') {
  useSessionMock.mockReturnValue({
    user: role === 'admin' ? adminUser : staffUser,
    status: 'authenticated',
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [{ path: '/admin/rooms/:roomId/layout', element: <LayoutEditorPage /> }],
    { initialEntries: ['/admin/rooms/r1/layout'] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

const cell = (label: string | RegExp) => screen.getByRole('gridcell', { name: label });

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('LayoutEditorPage', () => {
  it('initialises from an existing draft', async () => {
    mockApi();
    renderPage();

    expect(await screen.findByText('Draft v2')).toBeInTheDocument();
    expect(cell('Row 1, column 1, STANDARD seat A1')).toBeInTheDocument();
    expect(cell('Row 1, column 2, aisle')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled();
  });

  it('falls back to the published layout when no draft exists', async () => {
    mockApi({
      draft: null,
      room: {
        ...room,
        publishedLayout: { layoutId: 'pub1', version: 1, seatCount: 2, capacity: 2 },
      },
    });
    renderPage();

    expect(
      await screen.findByText('Published v1 — save to create a new draft'),
    ).toBeInTheDocument();
    expect(cell('Row 1, column 1, STANDARD seat A1')).toBeInTheDocument();
    expect(cell('Row 1, column 2, STANDARD seat A2')).toBeInTheDocument();
  });

  it('starts a new empty grid when neither draft nor published layout exists', async () => {
    mockApi({ draft: null });
    renderPage();

    expect(await screen.findByText('New layout')).toBeInTheDocument();
    // 8x12 grid
    expect(cell('Row 8, column 12, aisle')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();
  });

  it('paints a seat with the selected brush and saves with expected fields', async () => {
    const fetchMock = mockApi();
    renderPage();
    await screen.findByText('Draft v2');

    fireEvent.click(screen.getByRole('button', { name: /VIP/ }));
    fireEvent.pointerDown(cell('Row 1, column 2, aisle'));
    fireEvent.pointerUp(window);

    const saveButton = screen.getByRole('button', { name: 'Save draft' });
    expect(saveButton).toBeEnabled();
    fireEvent.click(saveButton);

    await waitFor(() => {
      const puts = fetchMock.mock.calls.filter(
        ([url, init]) => url.includes('/layout-draft') && init?.method === 'PUT',
      );
      expect(puts).toHaveLength(1);
      expect(JSON.parse(puts[0][1]?.body as string)).toEqual({
        expectedDraftId: 'd1',
        expectedUpdatedAt: '2026-01-02T00:00:00Z',
        gridRows: 3,
        gridCols: 4,
        seats: [
          { x: 0, y: 0, seatTypeCode: 'STANDARD' },
          { x: 1, y: 0, seatTypeCode: 'VIP' },
        ],
      });
    });
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Layout saved'));
    // Baseline updated → seat labels refresh and save disables again.
    expect(await screen.findByText('Draft v3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  });

  it('sends null expected fields when saving a new layout', async () => {
    const fetchMock = mockApi({ draft: null });
    renderPage();
    await screen.findByText('New layout');

    fireEvent.click(screen.getByRole('button', { name: /Standard/ }));
    fireEvent.pointerDown(cell('Row 1, column 1, aisle'));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => {
      const puts = fetchMock.mock.calls.filter(
        ([url, init]) => url.includes('/layout-draft') && init?.method === 'PUT',
      );
      expect(puts).toHaveLength(1);
      const body = JSON.parse(puts[0][1]?.body as string);
      expect(body.expectedDraftId).toBeNull();
      expect(body.expectedUpdatedAt).toBeNull();
      expect(body.seats).toEqual([{ x: 0, y: 0, seatTypeCode: 'STANDARD' }]);
    });
  });

  it('highlights the offending seat on INVALID_SEAT', async () => {
    mockApi({
      onRequest: (url, init) =>
        url.includes('/layout-draft') && init?.method === 'PUT'
          ? jsonResponse(
              {
                success: false,
                code: 'LAYOUT.INVALID_SEAT',
                message: 'Invalid seats',
                errors: [{ field: 'seats.1.seatTypeCode', message: 'Unknown seat type' }],
              },
              422,
            )
          : undefined,
    });
    renderPage();
    await screen.findByText('Draft v2');

    fireEvent.click(screen.getByRole('button', { name: /VIP/ }));
    fireEvent.pointerDown(cell('Row 1, column 2, aisle'));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(
      await screen.findByText('Seat at row 1, column 2: Unknown seat type'),
    ).toBeInTheDocument();
  });

  it('shows the changed alert with reload on LAYOUT.CHANGED', async () => {
    mockApi({
      onRequest: (url, init) =>
        url.includes('/layout-draft') && init?.method === 'PUT'
          ? jsonResponse({ success: false, code: 'LAYOUT.CHANGED', message: 'changed' }, 409)
          : undefined,
    });
    renderPage();
    await screen.findByText('Draft v2');

    fireEvent.click(screen.getByRole('button', { name: /VIP/ }));
    fireEvent.pointerDown(cell('Row 1, column 2, aisle'));
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(
      await screen.findByText('This draft was changed elsewhere. Reload to keep editing.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reload draft' }));
    await screen.findByText('Draft v2');
  });

  it('disables publish while dirty and publishes a clean draft', async () => {
    const fetchMock = mockApi();
    renderPage();
    await screen.findByText('Draft v2');

    fireEvent.click(screen.getByRole('button', { name: /VIP/ }));
    fireEvent.pointerDown(cell('Row 1, column 2, aisle'));
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();

    // Undo the paint (aisle brush) to return to a clean draft.
    fireEvent.pointerUp(window);
    fireEvent.click(screen.getByRole('button', { name: 'Aisle' }));
    fireEvent.pointerDown(cell('Row 1, column 2, VIP seat'));
    fireEvent.pointerUp(window);
    const publishButton = screen.getByRole('button', { name: 'Publish' });
    expect(publishButton).toBeEnabled();
    fireEvent.click(publishButton);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Existing showtimes keep the layout/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish' }));

    await waitFor(() => {
      const posts = fetchMock.mock.calls.filter(([url]) => url.includes('/layout-draft/publish'));
      expect(posts).toHaveLength(1);
      expect(JSON.parse(posts[0][1]?.body as string)).toEqual({
        expectedDraftId: 'd1',
        expectedUpdatedAt: '2026-01-02T00:00:00Z',
      });
    });
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Layout published'));
  });

  it('sends only one save request on a double click', async () => {
    const fetchMock = mockApi({
      onRequest: (url, init) =>
        url.includes('/layout-draft') && init?.method === 'PUT'
          ? new Promise<Response>((resolve) =>
              setTimeout(() => resolve(ok({ ...draft, version: 3 })), 50),
            )
          : undefined,
    });
    renderPage();
    await screen.findByText('Draft v2');

    fireEvent.click(screen.getByRole('button', { name: /VIP/ }));
    fireEvent.pointerDown(cell('Row 1, column 2, aisle'));
    const saveButton = screen.getByRole('button', { name: 'Save draft' });
    fireEvent.click(saveButton);
    fireEvent.click(saveButton);

    await waitFor(() => {
      const puts = fetchMock.mock.calls.filter(
        ([url, init]) => url.includes('/layout-draft') && init?.method === 'PUT',
      );
      expect(puts).toHaveLength(1);
    });
  });

  it('is read-only for staff (no toolbar, save or publish)', async () => {
    // Staff cannot read the draft endpoint (layouts:manage) → published layout only.
    mockApi({
      draft: null,
      room: {
        ...room,
        publishedLayout: { layoutId: 'pub1', version: 1, seatCount: 2, capacity: 2 },
      },
    });
    renderPage('staff');

    expect(await screen.findByText('Published v1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Standard/ })).not.toBeInTheDocument();
    // Cells stay focusable (aria-disabled) so keyboard users can navigate.
    expect(cell('Row 2, column 1, aisle')).toHaveAttribute('aria-disabled', 'true');
  });

  it('lets a read-only user keyboard-navigate but not paint', async () => {
    mockApi({
      draft: null,
      room: {
        ...room,
        publishedLayout: { layoutId: 'pub1', version: 1, seatCount: 2, capacity: 2 },
      },
    });
    renderPage('staff');
    await screen.findByText('Published v1');

    const origin = cell('Row 2, column 1, aisle');
    origin.focus();
    fireEvent.keyDown(origin, { key: 'ArrowRight' });
    const target = cell('Row 2, column 2, aisle');
    expect(target).toHaveFocus();

    // Enter must not paint.
    fireEvent.keyDown(target, { key: 'Enter' });
    expect(cell('Row 2, column 2, aisle')).toBeInTheDocument();
    // Pointer painting is also inert.
    fireEvent.pointerDown(target);
    expect(cell('Row 2, column 2, aisle')).toBeInTheDocument();
  });

  it('renders a closed room read-only with an info alert', async () => {
    mockApi({ room: { ...room, status: 'closed' } });
    renderPage();
    await screen.findByText('Draft v2');

    expect(
      screen.getByText('This room or cinema is closed. The layout is read-only.'),
    ).toBeInTheDocument();
    expect(cell('Row 2, column 1, aisle')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  });

  it('drops the server seat code when the seat at an anchor is repainted', async () => {
    mockApi();
    renderPage();
    await screen.findByText('Draft v2');

    fireEvent.click(screen.getByRole('button', { name: /VIP/ }));
    fireEvent.pointerDown(cell('Row 1, column 1, STANDARD seat A1'));

    // Same anchor, different type → A1 no longer shown.
    expect(cell('Row 1, column 1, VIP seat')).toBeInTheDocument();
    expect(screen.queryByText('A1')).not.toBeInTheDocument();
  });

  it('rejects an out-of-range resize and keeps the grid', async () => {
    mockApi();
    renderPage();
    await screen.findByText('Draft v2');

    fireEvent.change(screen.getByLabelText('Columns'), { target: { value: '99' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply size' }));

    expect(
      await screen.findByText('Columns must be a whole number between 1 and 50.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Columns')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(cell('Row 1, column 4, aisle')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Rows'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Columns'), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply size' }));
    expect(
      await screen.findByText('Rows must be a whole number between 1 and 30.'),
    ).toBeInTheDocument();
  });

  it('paints with the keyboard (Enter on a focused cell)', async () => {
    mockApi();
    renderPage();
    await screen.findByText('Draft v2');

    fireEvent.click(screen.getByRole('button', { name: /VIP/ }));
    const target = cell('Row 1, column 2, aisle');
    target.focus();
    fireEvent.keyDown(target, { key: 'Enter' });

    expect(cell('Row 1, column 2, VIP seat')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled();
  });

  it('moves focus with arrow keys', async () => {
    mockApi();
    renderPage();
    await screen.findByText('Draft v2');

    const origin = cell('Row 1, column 1, STANDARD seat A1');
    origin.focus();
    fireEvent.keyDown(origin, { key: 'ArrowRight' });

    expect(cell('Row 1, column 2, aisle')).toHaveFocus();
  });

  it('cancelling a destructive resize keeps every seat and the grid', async () => {
    mockApi();
    renderPage();
    await screen.findByText('Draft v2');

    fireEvent.click(screen.getByRole('button', { name: /Standard/ }));
    fireEvent.pointerDown(cell('Row 1, column 4, aisle'));
    fireEvent.pointerUp(window);

    fireEvent.change(screen.getByLabelText('Columns'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply size' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('1 seat(s) will be removed.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // Grid and seats unchanged.
    expect(cell('Row 1, column 4, STANDARD seat')).toBeInTheDocument();
  });

  it('asks before a resize that removes seats, and removes them on confirm', async () => {
    mockApi();
    renderPage();
    await screen.findByText('Draft v2');

    // A non-destructive shrink (all seats inside) applies without a dialog.
    fireEvent.change(screen.getByLabelText('Rows'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply size' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Rows'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply size' }));

    // Paint at column 4 then shrink to 2 cols.
    fireEvent.click(screen.getByRole('button', { name: /Standard/ }));
    fireEvent.pointerDown(cell('Row 1, column 4, aisle'));
    fireEvent.pointerUp(window);

    fireEvent.change(screen.getByLabelText('Columns'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply size' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('1 seat(s) will be removed.')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Resize' }));

    await waitFor(() =>
      expect(screen.queryByRole('gridcell', { name: /column 4/ })).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('gridcell', { name: /column 3/ })).not.toBeInTheDocument();
  });

  it('blocks navigation while dirty and proceeds on confirm', async () => {
    mockApi();
    const { router } = renderPage();
    await screen.findByText('Draft v2');

    fireEvent.pointerDown(cell('Row 1, column 2, aisle'));
    fireEvent.pointerUp(window);

    fireEvent.click(screen.getByRole('button', { name: /VIP/ }));
    fireEvent.pointerDown(cell('Row 2, column 2, aisle'));
    fireEvent.pointerUp(window);

    await router.navigate('/admin/rooms/r1/layout-other');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Discard unsaved changes?')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard changes' }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/admin/rooms/r1/layout-other'),
    );
  });

  it('reloads to the layout published elsewhere after CHANGED (no prior published)', async () => {
    let changed = false;
    mockApi({
      onRequest: (url, init) => {
        if (url.includes('/layout-draft') && init?.method === 'PUT') {
          changed = true;
          return jsonResponse({ success: false, code: 'LAYOUT.CHANGED' }, 409);
        }
        if (url.includes('/layout-draft')) {
          return Promise.resolve(ok({ draft: changed ? null : draft }));
        }
        if (url.includes('/rooms/')) {
          return Promise.resolve(
            ok(
              changed
                ? {
                    ...room,
                    publishedLayout: { layoutId: 'pub1', version: 1, seatCount: 2, capacity: 2 },
                  }
                : room,
            ),
          );
        }
        return undefined;
      },
    });
    renderPage();
    await screen.findByText('Draft v2');

    fireEvent.click(screen.getByRole('button', { name: /VIP/ }));
    fireEvent.pointerDown(cell('Row 1, column 2, aisle'));
    fireEvent.pointerUp(window);
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByText('This draft was changed elsewhere. Reload to keep editing.');

    fireEvent.click(screen.getByRole('button', { name: 'Reload draft' }));

    // The draft is gone and the room now points at the published v1.
    expect(
      await screen.findByText('Published v1 — save to create a new draft'),
    ).toBeInTheDocument();
    expect(cell('Row 1, column 2, STANDARD seat A2')).toBeInTheDocument();
  });

  it('reloads to the newer published version when the room moved on', async () => {
    let changed = false;
    const publishedV2 = { ...published, id: 'pub2', version: 2 };
    mockApi({
      room: {
        ...room,
        publishedLayout: { layoutId: 'pub1', version: 1, seatCount: 2, capacity: 2 },
      },
      onRequest: (url, init) => {
        if (url.includes('/layout-draft') && init?.method === 'PUT') {
          changed = true;
          return jsonResponse({ success: false, code: 'LAYOUT.CHANGED' }, 409);
        }
        if (url.includes('/layout-draft')) {
          return Promise.resolve(ok({ draft: changed ? null : draft }));
        }
        if (url.includes('/room-layouts/')) {
          return Promise.resolve(ok(changed ? publishedV2 : published));
        }
        if (url.includes('/rooms/')) {
          return Promise.resolve(
            ok(
              changed
                ? {
                    ...room,
                    publishedLayout: { layoutId: 'pub2', version: 2, seatCount: 2, capacity: 2 },
                  }
                : {
                    ...room,
                    publishedLayout: { layoutId: 'pub1', version: 1, seatCount: 2, capacity: 2 },
                  },
            ),
          );
        }
        return undefined;
      },
    });
    renderPage();
    await screen.findByText('Draft v2');

    fireEvent.click(screen.getByRole('button', { name: /VIP/ }));
    fireEvent.pointerDown(cell('Row 1, column 2, aisle'));
    fireEvent.pointerUp(window);
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByText('This draft was changed elsewhere. Reload to keep editing.');

    fireEvent.click(screen.getByRole('button', { name: 'Reload draft' }));

    // v2, not the stale v1 the room pointed at before the reload.
    expect(
      await screen.findByText('Published v2 — save to create a new draft'),
    ).toBeInTheDocument();
  });

  it('keeps local edits and shows an alert when the reload fetch fails', async () => {
    let changed = false;
    mockApi({
      onRequest: (url, init) => {
        if (url.includes('/layout-draft') && init?.method === 'PUT') {
          changed = true;
          return jsonResponse({ success: false, code: 'LAYOUT.CHANGED' }, 409);
        }
        if (url.includes('/rooms/') && changed) {
          return Promise.resolve(jsonResponse({ success: false, message: 'down' }, 500));
        }
        return undefined;
      },
    });
    renderPage();
    await screen.findByText('Draft v2');

    fireEvent.click(screen.getByRole('button', { name: /VIP/ }));
    fireEvent.pointerDown(cell('Row 1, column 2, aisle'));
    fireEvent.pointerUp(window);
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await screen.findByText('This draft was changed elsewhere. Reload to keep editing.');

    fireEvent.click(screen.getByRole('button', { name: 'Reload draft' }));

    // Local edits survive; the conflict alert (and its Reload button) stays.
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
    expect(cell('Row 1, column 2, VIP seat')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload draft' })).toBeInTheDocument();
  });

  it('adopts the publish response even when the room still shows the old layout', async () => {
    const publishedV3 = { ...published, id: 'pubNew', version: 3 };
    mockApi({
      room: {
        ...room,
        publishedLayout: { layoutId: 'pub1', version: 1, seatCount: 2, capacity: 2 },
      },
      onRequest: (url) => {
        if (url.includes('/layout-draft/publish')) {
          return Promise.resolve(ok(publishedV3));
        }
        // Stale room + layout fetches would return v1 if the editor re-adopted them.
        if (url.includes('/room-layouts/')) {
          return Promise.resolve(ok(published));
        }
        return undefined;
      },
    });
    renderPage();
    await screen.findByText('Draft v2');

    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish' }));

    expect(
      await screen.findByText('Published v3 — save to create a new draft'),
    ).toBeInTheDocument();
  });

  it.each(['/rooms/r1', '/seat-types'])(
    'offers retry when %s fails even though the draft loaded',
    async (endpoint) => {
      let failing = true;
      mockApi({
        onRequest: (url) =>
          failing && new URL(url, 'http://localhost').pathname.endsWith(endpoint)
            ? jsonResponse({ success: false, message: 'down' }, 500)
            : undefined,
      });
      renderPage();
      const retry = await screen.findByRole('button', { name: 'Retry' });
      failing = false;
      fireEvent.click(retry);
      expect(await screen.findByText('Draft v2')).toBeInTheDocument();
    },
  );

  it('retry after a load error refetches only enabled queries (staff)', async () => {
    const fetchMock = mockApi({
      onRequest: (url) =>
        url.includes('/rooms/')
          ? Promise.resolve(jsonResponse({ success: false, message: 'down' }, 500))
          : undefined,
    });
    renderPage('staff');

    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.filter(([url]) => url.includes('/rooms/')).length,
      ).toBeGreaterThanOrEqual(2),
    );
    expect(fetchMock.mock.calls.some(([url]) => url.includes('/layout-draft'))).toBe(false);
    expect(fetchMock.mock.calls.some(([url]) => url.includes('/room-layouts/'))).toBe(false);
  });

  it.each(['admin', 'staff'] as const)(
    'does not request a layout id for a room without a published layout (%s)',
    async (role) => {
      const fetchMock = mockApi({ draft: null });
      renderPage(role);

      await screen.findByText(role === 'admin' ? 'New layout' : 'No published layout');
      expect(fetchMock.mock.calls.some(([url]) => url.includes('/room-layouts/'))).toBe(false);
      expect(screen.queryByText('Something went wrong. Please try again.')).not.toBeInTheDocument();
    },
  );

  it('locks resize, save and brushes when the room is closed', async () => {
    const fetchMock = mockApi({ room: { ...room, status: 'closed' } });
    renderPage();
    await screen.findByText('Draft v2');

    expect(screen.getByRole('button', { name: 'Apply size' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Aisle' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /VIP/ })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    const puts = fetchMock.mock.calls.filter(
      ([url, init]) => url.includes('/layout-draft') && init?.method === 'PUT',
    );
    expect(puts).toHaveLength(0);
  });

  it('locks editing after the server reports LAYOUT.CLOSED', async () => {
    const fetchMock = mockApi({
      onRequest: (url, init) =>
        url.includes('/layout-draft') && init?.method === 'PUT'
          ? jsonResponse({ success: false, code: 'LAYOUT.CLOSED', message: 'closed' }, 409)
          : undefined,
    });
    renderPage();
    await screen.findByText('Draft v2');

    fireEvent.click(screen.getByRole('button', { name: /VIP/ }));
    fireEvent.pointerDown(cell('Row 1, column 2, aisle'));
    fireEvent.pointerUp(window);
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(
      await screen.findByText('This room or cinema is closed. The layout is read-only.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply size' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    const puts = fetchMock.mock.calls.filter(
      ([url, init]) => url.includes('/layout-draft') && init?.method === 'PUT',
    );
    expect(puts).toHaveLength(1);
  });
});
