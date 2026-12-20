import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CinemaAdminStatus, type CinemaAdmin } from '@/api/generated/model';
import type { SessionUser } from '@/features/auth/session';
import { useSession } from '@/features/auth/session';
import { CinemaDetailPage } from '@/features/cinemas/cinema-detail-page';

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
  email: 'admin@cinema.local',
  fullName: 'Admin',
  phone: null,
  dateOfBirth: null,
  role: 'admin',
  cinemaId: null,
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00Z',
};

const staffUser: SessionUser = { ...adminUser, id: 'u2', role: 'staff' };

const activeCinema: CinemaAdmin = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'CTS Landmark 81',
  slug: 'cts-landmark-81',
  streetAddress: '720A Điện Biên Phủ',
  ward: 'Phường Thạnh Mỹ Tây',
  province: 'TP. Hồ Chí Minh',
  phone: '1900 1234',
  status: CinemaAdminStatus.active,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

const inactiveCinema: CinemaAdmin = {
  ...activeCinema,
  id: '22222222-2222-4222-8222-222222222222',
  name: 'CTS Old Branch',
  slug: 'cts-old-branch',
  status: CinemaAdminStatus.inactive,
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function renderDetail(path: string, role: 'admin' | 'staff' = 'admin') {
  useSessionMock.mockReturnValue({
    user: role === 'admin' ? adminUser : staffUser,
    status: 'authenticated',
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: '/admin/cinemas/:id', element: <CinemaDetailPage /> },
      { path: '/admin/cinemas', element: <div>Cinemas list</div> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('CinemaDetailPage', () => {
  it('shows Cinema not found for invalid UUID without calling the API', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderDetail('/admin/cinemas/not-a-uuid');

    expect(screen.getByRole('heading', { name: 'Cinema not found' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('links Manage rooms with the exact cinema ID and reports inline CINEMA.SLUG_TAKEN keeping form values', async () => {
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'PATCH') {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              code: 'CINEMA.SLUG_TAKEN',
              message: 'Slug is already in use',
              errors: [{ field: 'slug', message: 'Slug is already in use' }],
            },
            409,
          ),
        );
      }
      return Promise.resolve(jsonResponse({ success: true, data: activeCinema }));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderDetail(`/admin/cinemas/${activeCinema.id}`);

    expect(await screen.findByRole('heading', { name: 'CTS Landmark 81' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Manage rooms' })).toHaveAttribute(
      'href',
      `/admin/cinemas/${activeCinema.id}/rooms`,
    );

    fireEvent.change(screen.getByLabelText(/^Slug/i), { target: { value: 'taken-slug' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(
      await screen.findByText('This slug is already in use by another cinema.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/^Slug/i)).toHaveValue('taken-slug');
  });

  it('blocks deactivating an active cinema when screenings are scheduled (CINEMA.SCHEDULED)', async () => {
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'PATCH') {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              code: 'CINEMA.SCHEDULED',
              message: 'Screenings still active',
            },
            409,
          ),
        );
      }
      return Promise.resolve(jsonResponse({ success: true, data: activeCinema }));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderDetail(`/admin/cinemas/${activeCinema.id}`);
    expect(await screen.findByRole('heading', { name: 'CTS Landmark 81' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Deactivate cinema' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Deactivate' }));

    expect(
      await screen.findByText(
        /Cannot deactivate this cinema while running or upcoming screenings/i,
      ),
    ).toBeInTheDocument();
  });

  it('switches immediately to read-only after closing an inactive cinema', async () => {
    const closedCinema: CinemaAdmin = { ...inactiveCinema, status: CinemaAdminStatus.closed };
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'PATCH') {
        return Promise.resolve(jsonResponse({ success: true, data: closedCinema }));
      }
      return Promise.resolve(jsonResponse({ success: true, data: inactiveCinema }));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderDetail(`/admin/cinemas/${inactiveCinema.id}`);
    expect(await screen.findByRole('heading', { name: 'CTS Old Branch' })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Cinema name/i)).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Close cinema' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Close permanently' }));

    expect(
      await screen.findByText(/This cinema is permanently closed and read-only/i),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(/^Cinema name/i)).toBeDisabled());
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close cinema' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reactivate cinema' })).not.toBeInTheDocument();
    expect(toastMock.success).toHaveBeenCalledWith('Cinema permanently closed');
  });

  it('preserves unsaved form edits when changing status and saves them cleanly afterwards', async () => {
    const patchPayloads: Array<Record<string, unknown>> = [];
    let currentCinema: CinemaAdmin = { ...activeCinema };

    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'PATCH') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        patchPayloads.push(body);
        currentCinema = {
          ...currentCinema,
          ...(typeof body.name === 'string' ? { name: body.name } : {}),
          ...(typeof body.status === 'string'
            ? { status: body.status as CinemaAdmin['status'] }
            : {}),
        };
        return Promise.resolve(jsonResponse({ success: true, data: currentCinema }));
      }
      return Promise.resolve(jsonResponse({ success: true, data: currentCinema }));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderDetail(`/admin/cinemas/${activeCinema.id}`);
    expect(await screen.findByRole('heading', { name: 'CTS Landmark 81' })).toBeInTheDocument();

    // Edit cinema name without saving yet.
    const nameInput = screen.getByLabelText(/^Cinema name/i);
    fireEvent.change(nameInput, { target: { value: 'CTS Landmark 81 Renovated' } });
    expect(nameInput).toHaveValue('CTS Landmark 81 Renovated');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();

    // Change lifecycle status (active -> inactive).
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate cinema' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Deactivate' }));

    expect(await screen.findByRole('button', { name: 'Reactivate cinema' })).toBeInTheDocument();
    expect(patchPayloads[0]).toEqual({ status: CinemaAdminStatus.inactive });

    // Unsaved form edit must NOT be lost after status change.
    expect(screen.getByLabelText(/^Cinema name/i)).toHaveValue('CTS Landmark 81 Renovated');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();

    // Saving afterwards sends only the edited field and resets cleanly.
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(patchPayloads[1]).toEqual({ name: 'CTS Landmark 81 Renovated' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled(),
    );
    expect(toastMock.success).toHaveBeenCalledWith('Cinema saved');
  });

  it('warns about unsaved edits before closing and resets to persisted closed data', async () => {
    const closedCinema: CinemaAdmin = { ...inactiveCinema, status: CinemaAdminStatus.closed };
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'PATCH') {
        return Promise.resolve(jsonResponse({ success: true, data: closedCinema }));
      }
      return Promise.resolve(jsonResponse({ success: true, data: inactiveCinema }));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderDetail(`/admin/cinemas/${inactiveCinema.id}`);
    expect(await screen.findByRole('heading', { name: 'CTS Old Branch' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^Cinema name/i), {
      target: { value: 'Unsaved Draft Name' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Close cinema' }));
    expect(await screen.findByText(/Unsaved form changes will be discarded/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close permanently' }));
    await waitFor(() => expect(screen.getByLabelText(/^Cinema name/i)).toBeDisabled());
    expect(screen.getByLabelText(/^Cinema name/i)).toHaveValue('CTS Old Branch');
  });

  it('opens in read-only mode for staff without write controls', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockImplementation(() =>
          Promise.resolve(jsonResponse({ success: true, data: activeCinema })),
        ),
    );

    renderDetail(`/admin/cinemas/${activeCinema.id}`, 'staff');
    expect(await screen.findByRole('heading', { name: 'CTS Landmark 81' })).toBeInTheDocument();

    expect(screen.getByLabelText(/^Cinema name/i)).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deactivate cinema' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Manage rooms' })).toHaveAttribute(
      'href',
      `/admin/cinemas/${activeCinema.id}/rooms`,
    );
  });
});
