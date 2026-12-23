import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CinemaAdminStatus, type CinemaAdmin } from '@/api/generated/model';
import type { SessionUser } from '@/features/auth/session';
import { useSession } from '@/features/auth/session';
import { CinemasPage } from '@/features/cinemas/cinemas-page';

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

const staffUser: SessionUser = {
  ...adminUser,
  id: 'u2',
  role: 'staff',
  cinemaId: '11111111-1111-4111-8111-111111111111',
};

const sampleCinemas: CinemaAdmin[] = [
  {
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
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'CTS Draft Hanoi',
    slug: 'cts-draft-hanoi',
    streetAddress: '191 Bà Triệu',
    ward: 'Phường Lê Đại Hành',
    province: 'Hà Nội',
    phone: null,
    status: CinemaAdminStatus.draft,
    createdAt: '2026-12-02T00:00:00Z',
    updatedAt: '2026-12-02T00:00:00Z',
  },
];

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function pageResponse(data = sampleCinemas, total = data.length) {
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

function renderCinemas(initialUrl = '/admin/cinemas', role: 'admin' | 'staff' = 'admin') {
  useSessionMock.mockReturnValue({
    user: role === 'admin' ? adminUser : staffUser,
    status: 'authenticated',
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: '*', element: <CinemasPage /> }], {
    initialEntries: [initialUrl],
  });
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

describe('CinemasPage', () => {
  it('loads cinemas with URL filters and links each row to /admin/cinemas/:id/rooms', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(pageResponse()));
    vi.stubGlobal('fetch', fetchMock);

    renderCinemas('/admin/cinemas?q=Landmark&status=active&province=TP.+H%E1%BB%93+Ch%C3%AD+Minh');

    expect(await screen.findByText('CTS Landmark 81')).toBeInTheDocument();
    const firstUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(firstUrl).toContain('q=Landmark');
    expect(firstUrl).toContain('status=active');
    expect(firstUrl).toContain('province=');

    expect(screen.getByRole('link', { name: 'Manage rooms for CTS Landmark 81' })).toHaveAttribute(
      'href',
      `/admin/cinemas/${sampleCinemas[0].id}/rooms`,
    );
    expect(screen.getByRole('link', { name: 'Manage rooms for CTS Draft Hanoi' })).toHaveAttribute(
      'href',
      `/admin/cinemas/${sampleCinemas[1].id}/rooms`,
    );
  });

  it('populates the Province select from cinemas and filters by exact province while preserving typed search', async () => {
    // Two pages exist, so page 2 is valid and the page does not correct the URL while loading.
    const fetchMock = vi
      .fn()
      .mockImplementation(() => Promise.resolve(pageResponse(sampleCinemas, 40)));
    vi.stubGlobal('fetch', fetchMock);

    const { router } = renderCinemas('/admin/cinemas?page=2', 'admin');
    expect(await screen.findByText('CTS Landmark 81')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'Draft' } });
    fireEvent.keyDown(screen.getByLabelText('Province / City'), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'Hà Nội' }));

    await waitFor(() => {
      const search = router.state.location.search;
      expect(search).toContain('q=Draft');
      expect(search).toContain('province=H%C3%A0+N%E1%BB%99i');
      expect(search).not.toContain('page=2');
    });
  });

  it('shows inline slug error on CINEMA.SLUG_TAKEN in create dialog and preserves inputs', async () => {
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'POST') {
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
      return Promise.resolve(pageResponse());
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCinemas('/admin/cinemas', 'admin');
    expect(await screen.findByText('CTS Landmark 81')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'New cinema' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Cinema name/i), {
      target: { value: 'CTS Landmark 81' },
    });
    expect(within(dialog).getByLabelText(/^Slug/i)).toHaveValue('cts-landmark-81');
    fireEvent.change(within(dialog).getByLabelText(/^Street address/i), {
      target: { value: '720A Điện Biên Phủ' },
    });
    fireEvent.change(within(dialog).getByLabelText(/^Ward/i), { target: { value: 'Phường 22' } });
    fireEvent.change(within(dialog).getByLabelText(/^Province/i), {
      target: { value: 'TP. Hồ Chí Minh' },
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Create draft cinema' }));

    expect(
      await within(dialog).findByText('This slug is already in use by another cinema.'),
    ).toBeInTheDocument();
    // Dialog stays open and inputs remain intact.
    expect(within(dialog).getByLabelText(/^Cinema name/i)).toHaveValue('CTS Landmark 81');
    expect(within(dialog).getByLabelText(/^Street address/i)).toHaveValue('720A Điện Biên Phủ');
  });

  it('blocks deactivating a cinema with upcoming screenings (CINEMA.SCHEDULED)', async () => {
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'PATCH') {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              code: 'CINEMA.SCHEDULED',
              message: 'Cancel or finish screenings before deactivating',
            },
            409,
          ),
        );
      }
      return Promise.resolve(pageResponse());
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCinemas('/admin/cinemas', 'admin');
    expect(await screen.findByText('CTS Landmark 81')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Deactivate CTS Landmark 81' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Deactivate' }));

    expect(
      await screen.findByText(
        /Cannot deactivate "CTS Landmark 81" while running or upcoming screenings/i,
      ),
    ).toBeInTheDocument();
    expect(toastMock.error).toHaveBeenCalled();
  });

  it('hides write controls for staff while keeping View and Rooms links', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => Promise.resolve(pageResponse([sampleCinemas[0]]))),
    );

    renderCinemas('/admin/cinemas', 'staff');
    expect(await screen.findByText('CTS Landmark 81')).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: 'New cinema' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Deactivate/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View CTS Landmark 81' })).toHaveAttribute(
      'href',
      `/admin/cinemas/${sampleCinemas[0].id}`,
    );
    expect(screen.getByRole('link', { name: 'Manage rooms for CTS Landmark 81' })).toHaveAttribute(
      'href',
      `/admin/cinemas/${sampleCinemas[0].id}/rooms`,
    );
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument(),
    );
  });
});
