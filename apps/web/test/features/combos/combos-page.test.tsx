import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ComboStatus, type Combo } from '@/api/generated/model';
import type { SessionUser } from '@/features/auth/session';
import { useSession } from '@/features/auth/session';
import { CombosPage } from '@/features/combos/combos-page';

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

const initialCombos: Combo[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    code: 'COMBO_SOLO',
    name: 'Solo Popcorn Combo',
    description: '1 regular popcorn + 1 drink',
    imageUrl: 'https://cdn.example.com/broken.jpg',
    price: 75000,
    status: ComboStatus.active,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    code: 'COMBO_COUPLE',
    name: 'Couple Combo',
    description: null,
    imageUrl: null,
    price: 120000,
    status: ComboStatus.inactive,
    createdAt: '2026-12-02T00:00:00Z',
    updatedAt: '2026-12-02T00:00:00Z',
  },
];

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function pageResponse(data: Combo[], total = data.length) {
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

function renderCombos(initialUrl = '/admin/combos', role: 'admin' | 'staff' = 'admin') {
  useSessionMock.mockReturnValue({
    user: role === 'admin' ? adminUser : staffUser,
    status: 'authenticated',
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: '*', element: <CombosPage /> }], {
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

describe('CombosPage', () => {
  it('displays VND prices and replaces broken images with fallback without breaking the table', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => Promise.resolve(pageResponse(initialCombos))),
    );

    renderCombos();

    expect(await screen.findByText('Solo Popcorn Combo')).toBeInTheDocument();
    expect(screen.getByText(/75\.000\s*₫/)).toBeInTheDocument();
    expect(screen.getByText(/120\.000\s*₫/)).toBeInTheDocument();

    const img = screen.getByAltText('Solo Popcorn Combo');
    fireEvent.error(img);

    expect(
      await screen.findByRole('img', { name: 'Solo Popcorn Combo image unavailable' }),
    ).toBeInTheDocument();
    // Table row and sibling data remain completely intact.
    expect(screen.getByText('COMBO_SOLO')).toBeInTheDocument();
    expect(screen.getByText('Couple Combo')).toBeInTheDocument();
  });

  it('rejects negative/decimal prices client-side and shows inline COMBO.CODE_TAKEN keeping inputs', async () => {
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'POST') {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              code: 'COMBO.CODE_TAKEN',
              message: 'Combo code is already in use',
              errors: [{ field: 'code', message: 'Combo code is already in use' }],
            },
            409,
          ),
        );
      }
      return Promise.resolve(pageResponse(initialCombos));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCombos();
    expect(await screen.findByText('Solo Popcorn Combo')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'New combo' }));
    const dialog = await screen.findByRole('dialog');

    fireEvent.change(within(dialog).getByLabelText(/^Code/i), { target: { value: 'COMBO_SOLO' } });
    fireEvent.change(within(dialog).getByLabelText(/^Name/i), { target: { value: 'Dup Combo' } });

    // Negative price rejected before sending POST.
    fireEvent.change(within(dialog).getByLabelText(/^Default price/i), {
      target: { value: '-5000' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create combo' }));
    expect(await within(dialog).findByText(/non-negative whole number/i)).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter((c) => c[1]?.method === 'POST')).toHaveLength(0);

    // Decimal price rejected before sending POST.
    fireEvent.change(within(dialog).getByLabelText(/^Default price/i), {
      target: { value: '85000.5' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create combo' }));
    expect(await within(dialog).findByText(/without decimals/i)).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter((c) => c[1]?.method === 'POST')).toHaveLength(0);

    // Valid integer price hits POST and reports COMBO.CODE_TAKEN inline while keeping inputs.
    fireEvent.change(within(dialog).getByLabelText(/^Default price/i), {
      target: { value: '85000' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create combo' }));
    expect(
      await within(dialog).findByText('This combo code is already in use.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/^Name/i)).toHaveValue('Dup Combo');
    expect(within(dialog).getByLabelText(/^Default price/i)).toHaveValue('85000');
  });

  it('shows COMBO.IN_USE error and keeps the record when deleting a referenced combo', async () => {
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'DELETE') {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              code: 'COMBO.IN_USE',
              message: 'Remove cinema combo offerings before deleting this combo',
            },
            409,
          ),
        );
      }
      return Promise.resolve(pageResponse(initialCombos));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCombos();
    expect(await screen.findByText('Solo Popcorn Combo')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Solo Popcorn Combo' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete combo' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/referenced by cinema offerings or historical records/i);
    expect(screen.getByText('Solo Popcorn Combo')).toBeInTheDocument();
    expect(toastMock.error).toHaveBeenCalled();
  });

  it('loads detail via GET /combos/:id, saves a new price and immediately shows the updated price in the table', async () => {
    let combos = [...initialCombos];
    const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'GET' && input.endsWith(`/combos/${initialCombos[0].id}`)) {
        return Promise.resolve(jsonResponse({ success: true, data: combos[0] }));
      }
      if (method === 'PATCH' && input.endsWith(`/combos/${initialCombos[0].id}`)) {
        const body = JSON.parse(String(init?.body)) as Partial<Combo>;
        combos = [{ ...combos[0], ...body, updatedAt: '2026-12-03T00:00:00Z' }, combos[1]];
        return Promise.resolve(jsonResponse({ success: true, data: combos[0] }));
      }
      return Promise.resolve(pageResponse(combos));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCombos();
    expect(await screen.findByText(/75\.000\s*₫/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit Solo Popcorn Combo' }));
    const priceInput = await screen.findByLabelText(/^Default price/i);
    expect(priceInput).toHaveValue('75000');

    fireEvent.change(priceInput, { target: { value: '89000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const table = screen.getByRole('table', { name: 'Combos' });
    expect(await within(table).findByText(/89\.000\s*₫/)).toBeInTheDocument();
    expect(within(table).queryByText(/75\.000\s*₫/)).not.toBeInTheDocument();
    expect(toastMock.success).toHaveBeenCalledWith('Combo COMBO_SOLO updated');
  });

  it('hides write controls for staff and opens detail dialog in read-only mode', async () => {
    const fetchMock = vi.fn().mockImplementation((input: string) => {
      if (input.endsWith(`/combos/${initialCombos[0].id}`)) {
        return Promise.resolve(jsonResponse({ success: true, data: initialCombos[0] }));
      }
      return Promise.resolve(pageResponse(initialCombos));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCombos('/admin/combos', 'staff');
    expect(await screen.findByText('Solo Popcorn Combo')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New combo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Stop selling/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'View Solo Popcorn Combo' }));
    const nameInput = await screen.findByLabelText(/^Name/i);
    await waitFor(() => expect(nameInput).toBeDisabled());
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  });
});
