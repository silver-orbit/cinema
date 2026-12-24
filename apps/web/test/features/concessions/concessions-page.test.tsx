import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getGetConcessionQueryKey } from '@/api/generated/endpoints/concessions/concessions';
import { ConcessionStatus, ConcessionType, type Concession } from '@/api/generated/model';
import type { SessionUser } from '@/features/auth/session';
import { useSession } from '@/features/auth/session';
import { ConcessionsPage } from '@/features/concessions/concessions-page';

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

const initialConcessions: Concession[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    type: ConcessionType.combo,
    code: 'CB-SOLO',
    name: 'Solo Popcorn Combo',
    description: '1 regular popcorn + 1 drink',
    imageUrl: 'https://cdn.example.com/broken.jpg',
    price: 75000,
    status: ConcessionStatus.active,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    type: ConcessionType.drink,
    code: 'DR-COLA',
    name: 'Coca-Cola',
    description: null,
    imageUrl: null,
    price: 30000,
    status: ConcessionStatus.active,
    createdAt: '2026-12-02T00:00:00Z',
    updatedAt: '2026-12-02T00:00:00Z',
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    type: ConcessionType.food,
    code: 'FD-POPCORN',
    name: 'Caramel Popcorn',
    description: null,
    imageUrl: null,
    price: 45000,
    status: ConcessionStatus.inactive,
    createdAt: '2026-12-03T00:00:00Z',
    updatedAt: '2026-12-03T00:00:00Z',
  },
];

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function pageResponse(data: Concession[], total = data.length) {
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

function renderConcessions(initialUrl = '/admin/concessions', role: 'admin' | 'staff' = 'admin') {
  useSessionMock.mockReturnValue({
    user: role === 'admin' ? adminUser : staffUser,
    status: 'authenticated',
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: '*', element: <ConcessionsPage /> }], {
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

describe('ConcessionsPage', () => {
  it('displays VND prices, type badges and replaces broken images with fallback without breaking the table', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => Promise.resolve(pageResponse(initialConcessions))),
    );

    renderConcessions();

    expect(await screen.findByText('Solo Popcorn Combo')).toBeInTheDocument();
    expect(screen.getByText(/75\.000\s*₫/)).toBeInTheDocument();
    expect(screen.getByText(/30\.000\s*₫/)).toBeInTheDocument();
    expect(screen.getByText(/45\.000\s*₫/)).toBeInTheDocument();

    const table = screen.getByRole('table', { name: 'Concessions' });
    expect(within(table).getByText('Combo')).toBeInTheDocument();
    expect(within(table).getByText('Drink')).toBeInTheDocument();
    expect(within(table).getByText('Food')).toBeInTheDocument();

    const img = screen.getByAltText('Solo Popcorn Combo');
    fireEvent.error(img);

    expect(
      await screen.findByRole('img', { name: 'Solo Popcorn Combo image unavailable' }),
    ).toBeInTheDocument();
    expect(screen.getByText('CB-SOLO')).toBeInTheDocument();
    expect(screen.getByText('Coca-Cola')).toBeInTheDocument();
  });

  it('filters concessions by type and updates URL and API query params', async () => {
    const fetchMock = vi.fn().mockImplementation((input: string) => {
      const url = new URL(input, 'http://localhost');
      const type = url.searchParams.get('type');
      const filtered = type
        ? initialConcessions.filter((item) => item.type === type)
        : initialConcessions;
      return Promise.resolve(pageResponse(filtered));
    });
    vi.stubGlobal('fetch', fetchMock);

    const { router } = renderConcessions('/admin/concessions');
    expect(await screen.findByText('Solo Popcorn Combo')).toBeInTheDocument();

    fireEvent.keyDown(screen.getByLabelText('Type'), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'Drink' }));

    await waitFor(() => expect(router.state.location.search).toContain('type=drink'));
    expect(await screen.findByText('Coca-Cola')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Solo Popcorn Combo')).not.toBeInTheDocument());
  });

  it('rejects negative/decimal prices client-side, sends selected type, and reports CONCESSION.CODE_TAKEN inline', async () => {
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'POST') {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              code: 'CONCESSION.CODE_TAKEN',
              message: 'Concession code is already in use',
              errors: [{ field: 'code', message: 'Concession code is already in use' }],
            },
            409,
          ),
        );
      }
      return Promise.resolve(pageResponse(initialConcessions));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderConcessions();
    expect(await screen.findByText('Solo Popcorn Combo')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'New concession' }));
    const dialog = await screen.findByRole('dialog');

    fireEvent.change(within(dialog).getByLabelText(/^Code/i), { target: { value: 'DR-COLA' } });
    fireEvent.keyDown(within(dialog).getByLabelText(/^Type/i), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'Drink' }));
    fireEvent.change(within(dialog).getByLabelText(/^Name/i), { target: { value: 'Dup Drink' } });

    // Negative price rejected before sending POST.
    fireEvent.change(within(dialog).getByLabelText(/^Default price/i), {
      target: { value: '-5000' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create concession' }));
    expect(await within(dialog).findByText(/non-negative whole number/i)).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter((c) => c[1]?.method === 'POST')).toHaveLength(0);

    // Decimal price rejected before sending POST.
    fireEvent.change(within(dialog).getByLabelText(/^Default price/i), {
      target: { value: '35000.5' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create concession' }));
    expect(await within(dialog).findByText(/without decimals/i)).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter((c) => c[1]?.method === 'POST')).toHaveLength(0);

    // Valid integer price hits POST with type='drink' and reports CONCESSION.CODE_TAKEN inline keeping inputs.
    fireEvent.change(within(dialog).getByLabelText(/^Default price/i), {
      target: { value: '35000' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create concession' }));
    expect(
      await within(dialog).findByText('This concession code is already in use.'),
    ).toBeInTheDocument();

    const postCall = fetchMock.mock.calls.find((c) => c[1]?.method === 'POST');
    expect(JSON.parse(String(postCall?.[1]?.body))).toMatchObject({
      code: 'DR-COLA',
      type: 'drink',
      price: 35000,
    });
    expect(within(dialog).getByLabelText(/^Name/i)).toHaveValue('Dup Drink');
    expect(within(dialog).getByLabelText(/^Default price/i)).toHaveValue('35000');
  });

  it('shows CONCESSION.IN_USE error and keeps the record when deleting a referenced concession', async () => {
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'DELETE') {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              code: 'CONCESSION.IN_USE',
              message: 'Remove cinema concession offerings before deleting this concession',
            },
            409,
          ),
        );
      }
      return Promise.resolve(pageResponse(initialConcessions));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderConcessions();
    expect(await screen.findByText('Solo Popcorn Combo')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Solo Popcorn Combo' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete concession' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/referenced by cinema offerings or orders/i);
    expect(screen.getByText('Solo Popcorn Combo')).toBeInTheDocument();
    expect(toastMock.error).toHaveBeenCalled();
  });

  it('loads detail via GET /admin/concessions/:id, keeps unsaved edits across detail refetch, and saves type & price changes', async () => {
    let concessions = [...initialConcessions];
    let detailFetches = 0;

    const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (
        method === 'GET' &&
        input.endsWith(`/api/v1/admin/concessions/${initialConcessions[0].id}`)
      ) {
        detailFetches += 1;
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              ...concessions[0],
              updatedAt: detailFetches === 1 ? '2026-12-01T00:00:00Z' : '2026-12-05T12:00:00Z',
            },
          }),
        );
      }
      if (
        method === 'PATCH' &&
        input.endsWith(`/api/v1/admin/concessions/${initialConcessions[0].id}`)
      ) {
        const body = JSON.parse(String(init?.body)) as Partial<Concession>;
        concessions = [
          { ...concessions[0], ...body, updatedAt: '2026-12-06T00:00:00Z' },
          concessions[1],
          concessions[2],
        ];
        return Promise.resolve(jsonResponse({ success: true, data: concessions[0] }));
      }
      return Promise.resolve(pageResponse(concessions));
    });
    vi.stubGlobal('fetch', fetchMock);

    const { queryClient } = renderConcessions();
    expect(await screen.findByText(/75\.000\s*₫/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit Solo Popcorn Combo' }));
    const priceInput = await screen.findByLabelText(/^Default price/i);
    const dialog = screen.getByRole('dialog');
    expect(priceInput).toHaveValue('75000');

    fireEvent.change(priceInput, { target: { value: '89000' } });
    fireEvent.keyDown(within(dialog).getByLabelText(/^Type/i), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'Food' }));

    // Simulate a background refetch returning a newer updatedAt while admin is still editing.
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: getGetConcessionQueryKey(initialConcessions[0].id),
      });
    });
    expect(detailFetches).toBeGreaterThanOrEqual(2);
    expect(within(dialog).getByLabelText(/^Default price/i)).toHaveValue('89000');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const table = screen.getByRole('table', { name: 'Concessions' });
    expect(await within(table).findByText(/89\.000\s*₫/)).toBeInTheDocument();
    expect(within(table).queryByText(/75\.000\s*₫/)).not.toBeInTheDocument();
    expect(toastMock.success).toHaveBeenCalledWith('Concession CB-SOLO updated');
  });

  it('hides write controls for staff and opens detail dialog in read-only mode', async () => {
    const fetchMock = vi.fn().mockImplementation((input: string) => {
      if (input.endsWith(`/api/v1/admin/concessions/${initialConcessions[0].id}`)) {
        return Promise.resolve(jsonResponse({ success: true, data: initialConcessions[0] }));
      }
      return Promise.resolve(pageResponse(initialConcessions));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderConcessions('/admin/concessions', 'staff');
    expect(await screen.findByText('Solo Popcorn Combo')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New concession' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Stop selling/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'View Solo Popcorn Combo' }));
    const nameInput = await screen.findByLabelText(/^Name/i);
    await waitFor(() => expect(nameInput).toBeDisabled());
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  });
});
