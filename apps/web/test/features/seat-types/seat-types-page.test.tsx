import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/features/auth/session';
import { useSession } from '@/features/auth/session';
import { SeatTypesPage } from '@/features/seat-types/seat-types-page';
import { i18n } from '@/i18n';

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

const sampleTypes = [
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
    name: 'VIP seat',
    width: 2,
    maxOccupancy: 2,
    createdAt: '2026-01-02T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
  },
];

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function pageResponse(data = sampleTypes, total = data.length) {
  return jsonResponse({
    success: true,
    data,
    meta: {
      total,
      page: 1,
      limit: 20,
      totalPages: Math.max(1, Math.ceil(total / 20)),
      hasNextPage: false,
      hasPreviousPage: false,
    },
  });
}

const isSeatTypesUrl = (url: string) =>
  new URL(url, 'http://localhost').pathname === '/api/v1/admin/seat-types';

function mockApi(
  overrides: {
    onRequest?: (url: string, init?: RequestInit) => Response | Promise<Response> | undefined;
  } = {},
) {
  const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
    const custom = overrides.onRequest?.(input, init);
    if (custom) return Promise.resolve(custom);

    const method = (init?.method ?? 'GET').toUpperCase();
    if (isSeatTypesUrl(input) && method === 'GET') {
      return Promise.resolve(pageResponse());
    }
    if (isSeatTypesUrl(input) && method === 'POST') {
      return Promise.resolve(jsonResponse({ success: true, data: sampleTypes[1] }, 201));
    }
    throw new Error(`Unexpected request: ${method} ${input}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderAt(path: string, role: 'admin' | 'staff' = 'admin') {
  useSessionMock.mockReturnValue({
    user: role === 'admin' ? adminUser : staffUser,
    status: 'authenticated',
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: '*', element: <SeatTypesPage /> }], {
    initialEntries: [path],
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient, unmount: view.unmount };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SeatTypesPage', () => {
  it('renders rows from the API', async () => {
    mockApi();
    renderAt('/admin/seat-types');

    expect(await screen.findByText('STANDARD')).toBeInTheDocument();
    expect(screen.getByText('VIP seat')).toBeInTheDocument();
    expect(screen.getByText('2 cells')).toBeInTheDocument();
    expect(screen.getByText('2 guests')).toBeInTheDocument();
  });

  it('debounces the search box into q and resets the page', async () => {
    mockApi();
    const { router } = renderAt('/admin/seat-types?page=3');

    await screen.findByText('STANDARD');
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'vip' } });

    await waitFor(() => {
      const params = router.state.location.search;
      expect(params).toContain('q=vip');
      expect(params).not.toContain('page=3');
    });
  });

  it('updates the search box when q changes from outside', async () => {
    mockApi();
    const { router } = renderAt('/admin/seat-types?q=vip');

    const input = await screen.findByLabelText('Search');
    expect(input).toHaveValue('vip');

    act(() => {
      router.navigate('/admin/seat-types?q=new');
    });
    await waitFor(() => expect(input).toHaveValue('new'));
  });

  it('replaces an out-of-range page with the last valid page', async () => {
    mockApi();
    const { router } = renderAt('/admin/seat-types?page=3');

    await waitFor(() => expect(router.state.location.search).not.toContain('page=3'));
    expect(router.state.location.search).not.toContain('page=');
  });

  it('writes the sort to the URL when a header is clicked', async () => {
    mockApi();
    const { router } = renderAt('/admin/seat-types');

    await screen.findByText('STANDARD');
    fireEvent.click(screen.getByRole('button', { name: 'Name' }));

    await waitFor(() => expect(router.state.location.search).toContain('sort=name'));
  });

  it('hides manage actions from staff', async () => {
    mockApi();
    renderAt('/admin/seat-types', 'staff');

    await screen.findByText('STANDARD');
    expect(screen.queryByRole('button', { name: 'New seat type' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit VIP seat' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete VIP seat' })).not.toBeInTheDocument();
  });

  it('creates a seat type with an uppercased code and refetches the list', async () => {
    const fetchMock = mockApi();
    renderAt('/admin/seat-types');
    await screen.findByText('STANDARD');

    fireEvent.click(screen.getByRole('button', { name: 'New seat type' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Code/), {
      target: { value: 'vip' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Name/), {
      target: { value: 'VIP seat' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create seat type' }));

    await waitFor(() => {
      const posts = fetchMock.mock.calls.filter(
        ([url, init]) => isSeatTypesUrl(url) && init?.method === 'POST',
      );
      expect(posts).toHaveLength(1);
      expect(JSON.parse(posts[0][1]?.body as string)).toMatchObject({
        code: 'VIP',
        name: 'VIP seat',
      });
    });
    // The list is invalidated → a second GET /admin/seat-types call happens.
    await waitFor(() => {
      const gets = fetchMock.mock.calls.filter(
        ([url, init]) => isSeatTypesUrl(url) && (init?.method ?? 'GET') === 'GET',
      );
      expect(gets.length).toBeGreaterThanOrEqual(2);
    });
    expect(toastMock.success).toHaveBeenCalledWith('Seat type created');
  });

  it('shows CODE_TAKEN under the code field', async () => {
    mockApi({
      onRequest: (url, init) =>
        isSeatTypesUrl(url) && init?.method === 'POST'
          ? jsonResponse({ success: false, code: 'SEAT_TYPE.CODE_TAKEN', message: 'taken' }, 409)
          : undefined,
    });
    renderAt('/admin/seat-types');
    await screen.findByText('STANDARD');

    fireEvent.click(screen.getByRole('button', { name: 'New seat type' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Code/), { target: { value: 'VIP' } });
    fireEvent.change(within(dialog).getByLabelText(/Name/), { target: { value: 'VIP seat' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create seat type' }));

    expect(
      await within(dialog).findByText('This seat type code is already in use.'),
    ).toBeInTheDocument();
  });

  it('keeps the submit button disabled while the create request is pending', async () => {
    mockApi({
      onRequest: (url, init) =>
        isSeatTypesUrl(url) && init?.method === 'POST'
          ? new Promise<Response>(() => {})
          : undefined,
    });
    renderAt('/admin/seat-types');
    await screen.findByText('STANDARD');

    fireEvent.click(screen.getByRole('button', { name: 'New seat type' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Code/), { target: { value: 'VIP' } });
    fireEvent.change(within(dialog).getByLabelText(/Name/), { target: { value: 'VIP seat' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create seat type' }));

    expect(await within(dialog).findByRole('button', { name: 'Creating…' })).toBeDisabled();
  });

  it('shows the IN_USE alert when editing a used seat type', async () => {
    mockApi({
      onRequest: (url, init) =>
        url === '/api/v1/admin/seat-types/VIP' && init?.method === 'PATCH'
          ? jsonResponse({ success: false, code: 'SEAT_TYPE.IN_USE', message: 'in use' }, 409)
          : undefined,
    });
    renderAt('/admin/seat-types');
    await screen.findByText('STANDARD');

    fireEvent.click(screen.getByRole('button', { name: 'Edit VIP seat' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Name/), { target: { value: 'VIP luxe' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    expect(
      await within(dialog).findByText(
        'This seat type is used by room layouts or price lists. You can only change its name.',
      ),
    ).toBeInTheDocument();
  });

  it('toasts the IN_USE message and closes on a failed delete', async () => {
    mockApi({
      onRequest: (url, init) =>
        url === '/api/v1/admin/seat-types/VIP' && init?.method === 'DELETE'
          ? jsonResponse({ success: false, code: 'SEAT_TYPE.IN_USE', message: 'in use' }, 409)
          : undefined,
    });
    renderAt('/admin/seat-types');
    await screen.findByText('STANDARD');

    fireEvent.click(screen.getByRole('button', { name: 'Delete VIP seat' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith(
        'This seat type is used by room layouts or price lists and cannot be changed or deleted.',
      ),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('stays open on Escape while a save is pending', async () => {
    mockApi({
      onRequest: (url, init) =>
        isSeatTypesUrl(url) && init?.method === 'POST'
          ? new Promise<Response>(() => {})
          : undefined,
    });
    renderAt('/admin/seat-types');
    await screen.findByText('STANDARD');

    fireEvent.click(screen.getByRole('button', { name: 'New seat type' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Code/), { target: { value: 'VIP' } });
    fireEvent.change(within(dialog).getByLabelText(/Name/), { target: { value: 'VIP seat' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create seat type' }));

    await within(dialog).findByRole('button', { name: 'Creating…' });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
  });

  it('still invalidates the list when the dialog unmounts before the response', async () => {
    let resolvePost: (r: Response) => void = () => {};
    mockApi({
      onRequest: (url, init) =>
        isSeatTypesUrl(url) && init?.method === 'POST'
          ? new Promise<Response>((resolve) => {
              resolvePost = resolve;
            })
          : undefined,
    });
    const { queryClient, unmount } = renderAt('/admin/seat-types');
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    await screen.findByText('STANDARD');

    fireEvent.click(screen.getByRole('button', { name: 'New seat type' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Code/), { target: { value: 'VIP' } });
    fireEvent.change(within(dialog).getByLabelText(/Name/), { target: { value: 'VIP seat' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create seat type' }));
    await within(dialog).findByRole('button', { name: 'Creating…' });

    unmount();
    resolvePost(jsonResponse({ success: true, data: sampleTypes[1] }, 201));

    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['/admin/seat-types'] }),
    );
    expect(toastMock.success).toHaveBeenCalledWith('Seat type created');
  });

  it('merges the debounced search with a width filter chosen mid-debounce', async () => {
    const fetchMock = mockApi();
    const { router } = renderAt('/admin/seat-types');
    await screen.findByText('STANDARD');

    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'VIP' } });
    act(() => {
      router.navigate('/admin/seat-types?width=2', { replace: true });
    });

    await waitFor(() => {
      const search = router.state.location.search;
      expect(search).toContain('q=VIP');
      expect(search).toContain('width=2');
      const gets = fetchMock.mock.calls.filter(
        ([url, init]) => isSeatTypesUrl(url) && (init?.method ?? 'GET') === 'GET',
      );
      expect(gets.at(-1)?.[0]).toContain('q=VIP');
      expect(gets.at(-1)?.[0]).toContain('width=2');
    });
  });

  it('merges the debounced search with a sort chosen mid-debounce', async () => {
    mockApi();
    const { router } = renderAt('/admin/seat-types');
    await screen.findByText('STANDARD');

    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'VIP' } });
    fireEvent.click(screen.getByRole('button', { name: 'Name' }));

    await waitFor(() => {
      const search = router.state.location.search;
      expect(search).toContain('q=VIP');
      expect(search).toContain('sort=name');
    });
  });

  it('keeps Save disabled when the edit only adds trailing whitespace', async () => {
    mockApi();
    renderAt('/admin/seat-types');
    await screen.findByText('STANDARD');

    fireEvent.click(screen.getByRole('button', { name: 'Edit VIP seat' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Name/), { target: { value: 'VIP seat ' } });

    expect(within(dialog).getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });

  it('sends no PATCH when a forced submit produces an empty diff', async () => {
    const fetchMock = mockApi();
    renderAt('/admin/seat-types');
    await screen.findByText('STANDARD');

    fireEvent.click(screen.getByRole('button', { name: 'Edit VIP seat' }));
    const dialog = await screen.findByRole('dialog');
    const form = dialog.querySelector('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form!);

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const patches = fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH');
    expect(patches).toHaveLength(0);
  });

  it('shows the table and its counts in Vietnamese', async () => {
    await i18n.changeLanguage('vi');
    mockApi();
    renderAt('/admin/seat-types');

    expect(await screen.findByText('2 ô')).toBeInTheDocument();
    expect(screen.getByText('2 người')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Loại ghế' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sửa VIP seat' })).toBeInTheDocument();
  });
});
