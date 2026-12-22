import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getListCatalogCinemaConcessionsQueryKey,
  getListCinemaConcessionsQueryKey,
  getListConcessionsQueryKey,
} from '@/api/generated/endpoints/concessions/concessions';
import {
  CinemaAdminStatus,
  ConcessionStatus,
  type CinemaAdmin,
  type CinemaConcession,
  type Concession,
  type Me,
} from '@/api/generated/model';
import { CinemaConcessionsPage } from '@/features/concessions/cinema-concessions-page';

const CINEMA_A_ID = '11111111-1111-4111-8111-111111111111';
const CINEMA_B_ID = '22222222-2222-4222-8222-222222222222';
const cinemaAPath = `/api/v1/admin/cinemas/${CINEMA_A_ID}`;
const cinemaBPath = `/api/v1/admin/cinemas/${CINEMA_B_ID}`;
const offeringsAPath = `${cinemaAPath}/concessions`;
const offeringsBPath = `${cinemaBPath}/concessions`;
const CONCESSION_1_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CONCESSION_2_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CONCESSION_3_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const adminSession: Me = {
  id: 'u-admin',
  email: 'admin@cinema.local',
  fullName: 'Admin',
  phone: null,
  dateOfBirth: null,
  role: 'admin',
  cinemaId: null,
  emailVerified: true,
  createdAt: '2026-12-01T00:00:00Z',
};

const staffSession: Me = {
  ...adminSession,
  id: 'u-staff',
  email: 'staff@cinema.local',
  fullName: 'Staff',
  role: 'staff',
  cinemaId: CINEMA_A_ID,
};

const { mockSession } = vi.hoisted(() => ({
  mockSession: {
    status: 'authenticated' as const,
    user: null as Me | null,
  },
}));

vi.mock('@/features/auth/session', () => ({
  useSession: () => mockSession,
}));

const cinemaA: CinemaAdmin = {
  id: CINEMA_A_ID,
  name: 'CTS Landmark 81',
  slug: 'cts-landmark-81',
  streetAddress: '720A Dien Bien Phu',
  ward: 'Ward 22',
  province: 'Ho Chi Minh City',
  phone: '1900 1234',
  status: CinemaAdminStatus.active,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

const cinemaB: CinemaAdmin = {
  ...cinemaA,
  id: CINEMA_B_ID,
  name: 'CTS Ha Noi',
  slug: 'cts-ha-noi',
  province: 'Ha Noi',
};

const offeringA1: CinemaConcession = {
  cinemaId: CINEMA_A_ID,
  concessionId: CONCESSION_1_ID,
  type: 'food',
  code: 'FD-POPCORN-L',
  name: 'Caramel Popcorn',
  description: 'Large tub',
  imageUrl: null,
  catalogPrice: 65000,
  priceOverride: null,
  effectivePrice: 65000,
  active: true,
  concessionStatus: ConcessionStatus.active,
  createdAt: '2026-12-10T00:00:00Z',
  updatedAt: '2026-12-10T00:00:00Z',
};

const offeringA2: CinemaConcession = {
  cinemaId: CINEMA_A_ID,
  concessionId: CONCESSION_2_ID,
  type: 'combo',
  code: 'CB-DUO',
  name: 'Duo Combo',
  description: '1 popcorn + 2 drinks',
  imageUrl: null,
  catalogPrice: 129000,
  priceOverride: 139000,
  effectivePrice: 139000,
  active: false,
  concessionStatus: ConcessionStatus.inactive,
  createdAt: '2026-12-11T00:00:00Z',
  updatedAt: '2026-12-11T00:00:00Z',
};

const offeringB1: CinemaConcession = {
  cinemaId: CINEMA_B_ID,
  concessionId: CONCESSION_3_ID,
  type: 'drink',
  code: 'DR-COKE-L',
  name: 'Coca-Cola Large',
  description: null,
  imageUrl: null,
  catalogPrice: 35000,
  priceOverride: 0,
  effectivePrice: 0,
  active: true,
  concessionStatus: ConcessionStatus.active,
  createdAt: '2026-12-12T00:00:00Z',
  updatedAt: '2026-12-12T00:00:00Z',
};

const catalogItems: Concession[] = [
  {
    id: CONCESSION_1_ID,
    code: 'FD-POPCORN-L',
    type: 'food',
    name: 'Caramel Popcorn',
    description: 'Large tub',
    imageUrl: null,
    price: 65000,
    status: ConcessionStatus.active,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  },
  {
    id: CONCESSION_3_ID,
    code: 'DR-COKE-L',
    type: 'drink',
    name: 'Coca-Cola Large',
    description: null,
    imageUrl: null,
    price: 35000,
    status: ConcessionStatus.active,
    createdAt: '2026-12-02T00:00:00Z',
    updatedAt: '2026-12-02T00:00:00Z',
  },
];

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function pageResponse<T>(data: T[], page = 1, limit = 20, total = data.length) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return jsonResponse({
    success: true,
    data,
    meta: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  });
}

function renderAt(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: '/admin/cinemas/:id/concessions', element: <CinemaConcessionsPage /> },
      { path: '/admin/cinemas/:id', element: <h1>Cinema details</h1> },
      { path: '/admin/cinemas', element: <h1>Cinemas list</h1> },
      { path: '/admin/concessions', element: <h1>Chain concessions</h1> },
    ],
    { initialEntries: [path] },
  );
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...utils, queryClient, router };
}

function selectOption(trigger: HTMLElement, optionPattern: RegExp) {
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.click(screen.getByRole('option', { name: optionPattern }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mockSession.user = adminSession;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('CinemaConcessionsPage', () => {
  it('loads cinema name & offerings with VND default/override/free prices, food/drink/combo types, and omits type query param', async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET';
        requestedUrls.push(url);
        if (method === 'GET' && url === cinemaAPath) {
          return Promise.resolve(jsonResponse({ success: true, data: cinemaA }));
        }
        if (method === 'GET' && new URL(url, 'http://localhost').pathname === offeringsAPath) {
          return Promise.resolve(pageResponse([offeringA1, offeringA2]));
        }
        return Promise.reject(new Error(`Unexpected URL: ${url}`));
      }),
    );

    renderAt(`/admin/cinemas/${CINEMA_A_ID}/concessions`);

    expect(
      await screen.findByRole('heading', { name: 'CTS Landmark 81 · Concessions' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Caramel Popcorn')).toBeInTheDocument();
    expect(screen.getByText('Duo Combo')).toBeInTheDocument();
    expect(screen.getByText('Food')).toBeInTheDocument();
    expect(screen.getByText('Combo')).toBeInTheDocument();
    expect(screen.getByText('Catalog default')).toBeInTheDocument();
    expect(screen.getByText('Override')).toBeInTheDocument();
    expect(screen.getByText('Catalog paused')).toBeInTheDocument();

    // Admin cinema concessions list must NOT send `type` query param.
    const listUrl = requestedUrls.find(
      (u) => new URL(u, 'http://localhost').pathname === offeringsAPath,
    )!;
    expect(new URL(listUrl, 'http://localhost').searchParams.has('type')).toBe(false);
  });

  it('adds a free (0 VND) override, edits an offering via GET detail back to null default, and invalidates only this cinemaId', async () => {
    const putCalls: { url: string; body: unknown }[] = [];
    const offeringsState: CinemaConcession[] = [offeringA2];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        const method = (init?.method ?? 'GET').toUpperCase();
        if (method === 'GET' && url === cinemaAPath) {
          return Promise.resolve(jsonResponse({ success: true, data: cinemaA }));
        }
        const concessionId = [CONCESSION_2_ID, CONCESSION_3_ID].find(
          (id) => url === `${offeringsAPath}/${id}`,
        );
        if (method === 'PUT' && concessionId) {
          const body = JSON.parse(String(init?.body)) as {
            active: boolean;
            priceOverride: number | null;
          };
          putCalls.push({ url, body });
          const base =
            concessionId === CONCESSION_2_ID
              ? offeringA2
              : {
                  ...offeringB1,
                  cinemaId: CINEMA_A_ID,
                  concessionId: CONCESSION_3_ID,
                };
          const updated: CinemaConcession = {
            ...base,
            active: body.active,
            priceOverride: body.priceOverride,
            effectivePrice: body.priceOverride ?? base.catalogPrice,
          };
          const idx = offeringsState.findIndex((o) => o.concessionId === concessionId);
          if (idx >= 0) offeringsState[idx] = updated;
          else offeringsState.push(updated);
          return Promise.resolve(jsonResponse({ success: true, data: updated }));
        }
        if (method === 'GET' && concessionId) {
          const found = offeringsState.find((o) => o.concessionId === concessionId);
          if (!found) {
            return Promise.resolve(
              jsonResponse(
                { success: false, code: 'CONCESSION.NOT_FOUND', message: 'Offering not found' },
                404,
              ),
            );
          }
          return Promise.resolve(jsonResponse({ success: true, data: found }));
        }
        if (method === 'GET' && new URL(url, 'http://localhost').pathname === offeringsAPath) {
          return Promise.resolve(pageResponse([...offeringsState]));
        }
        if (
          method === 'GET' &&
          new URL(url, 'http://localhost').pathname === '/api/v1/admin/concessions'
        ) {
          return Promise.resolve(pageResponse(catalogItems, 1, 5));
        }
        return Promise.reject(new Error(`Unexpected URL: ${method} ${url}`));
      }),
    );

    const { queryClient } = renderAt(`/admin/cinemas/${CINEMA_A_ID}/concessions`);
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    expect(await screen.findByText('Duo Combo')).toBeInTheDocument();

    // 1. Add Coca-Cola Large with a 0 VND (Free) override.
    fireEvent.click(screen.getByRole('button', { name: 'Add offering' }));
    const addDialog = await screen.findByRole('dialog', { name: 'Configure cinema offering' });
    fireEvent.click(await within(addDialog).findByRole('radio', { name: /Coca-Cola Large/ }));
    const pricingTrigger = within(addDialog).getByRole('combobox', { name: 'Pricing rule' });
    await waitFor(() => {
      expect(pricingTrigger).not.toBeDisabled();
    });
    selectOption(pricingTrigger, /Custom cinema price/);
    fireEvent.change(within(addDialog).getByLabelText(/Custom cinema price/), {
      target: { value: '0' },
    });
    expect(within(addDialog).getByText(/Free item/i)).toBeInTheDocument();
    fireEvent.click(within(addDialog).getByRole('button', { name: 'Add offering' }));

    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Configure cinema offering' }),
      ).not.toBeInTheDocument();
    });
    expect(putCalls[0]).toEqual({
      url: expect.stringContaining(`${offeringsAPath}/${CONCESSION_3_ID}`),
      body: { active: true, priceOverride: 0 },
    });
    expect(await screen.findByText('Coca-Cola Large')).toBeInTheDocument();
    expect(screen.getByText('Override · Free')).toBeInTheDocument();

    // 2. Edit Duo Combo via GET /admin/cinemas/:id/concessions/:concessionId -> switch to catalog default (null).
    fireEvent.click(screen.getByRole('button', { name: 'Edit Duo Combo' }));
    const editDialog = await screen.findByRole('dialog', { name: 'Edit offering CB-DUO' });
    expect(within(editDialog).getByText(/Catalog default:/)).toBeInTheDocument();
    selectOption(
      within(editDialog).getByRole('combobox', { name: 'Pricing rule' }),
      /Use catalog default price/,
    );
    fireEvent.click(within(editDialog).getByRole('button', { name: 'Save offering' }));

    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Edit offering CB-DUO' }),
      ).not.toBeInTheDocument();
    });
    expect(putCalls[1]).toEqual({
      url: expect.stringContaining(`${offeringsAPath}/${CONCESSION_2_ID}`),
      body: { active: false, priceOverride: null },
    });

    // Invalidations must be strictly scoped to CINEMA_A_ID, never CINEMA_B_ID or chain catalog.
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: getListCinemaConcessionsQueryKey(CINEMA_A_ID),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: getListCatalogCinemaConcessionsQueryKey(CINEMA_A_ID),
    });
    expect(invalidateSpy).not.toHaveBeenCalledWith({
      queryKey: getListCinemaConcessionsQueryKey(CINEMA_B_ID),
    });
    expect(invalidateSpy).not.toHaveBeenCalledWith({
      queryKey: getListConcessionsQueryKey(),
    });
  });

  it('toggles active status with confirmation and removes an offering via DELETE with confirmation', async () => {
    const offeringsState: CinemaConcession[] = [offeringA1];
    const putBodies: unknown[] = [];
    const deletedUrls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        const method = (init?.method ?? 'GET').toUpperCase();
        if (method === 'GET' && url === cinemaAPath) {
          return Promise.resolve(jsonResponse({ success: true, data: cinemaA }));
        }
        if (method === 'PUT' && url === `${offeringsAPath}/${CONCESSION_1_ID}`) {
          const body = JSON.parse(String(init?.body)) as {
            active: boolean;
            priceOverride: number | null;
          };
          putBodies.push(body);
          offeringsState[0] = { ...offeringsState[0], active: body.active };
          return Promise.resolve(jsonResponse({ success: true, data: offeringsState[0] }));
        }
        if (method === 'DELETE' && url === `${offeringsAPath}/${CONCESSION_1_ID}`) {
          deletedUrls.push(url);
          offeringsState.splice(0, offeringsState.length);
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        if (method === 'GET' && new URL(url, 'http://localhost').pathname === offeringsAPath)
          return Promise.resolve(pageResponse([...offeringsState]));
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    renderAt(`/admin/cinemas/${CINEMA_A_ID}/concessions`);
    expect(await screen.findByText('Caramel Popcorn')).toBeInTheDocument();

    // Pause active offering -> PUT { active: false, priceOverride: null }.
    fireEvent.click(screen.getByRole('button', { name: 'Pause Caramel Popcorn' }));
    const pauseConfirm = await screen.findByRole('dialog', {
      name: /Pause "Caramel Popcorn"/,
    });
    fireEvent.click(within(pauseConfirm).getByRole('button', { name: 'Pause offering' }));
    await waitFor(() => {
      expect(putBodies).toEqual([{ active: false, priceOverride: null }]);
    });

    // Remove offering -> confirmation dialog -> DELETE /admin/cinemas/:id/concessions/:concessionId.
    fireEvent.click(screen.getByRole('button', { name: 'Remove Caramel Popcorn' }));
    const removeConfirm = await screen.findByRole('dialog', {
      name: /Remove "Caramel Popcorn"/,
    });
    expect(within(removeConfirm).getByText(/stays intact for other cinemas/i)).toBeInTheDocument();
    fireEvent.click(within(removeConfirm).getByRole('button', { name: 'Remove offering' }));

    await waitFor(() => {
      expect(deletedUrls).toHaveLength(1);
    });
    expect(deletedUrls[0]).toContain(`${offeringsAPath}/${CONCESSION_1_ID}`);
    expect(
      await screen.findByText('No concessions configured for this cinema yet.'),
    ).toBeInTheDocument();
  });

  it('does not leak Cinema A cache or rows when switching to Cinema B', async () => {
    let resolveCinemaBOfferings!: (value: Response) => void;

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET';
        if (method === 'GET' && url === cinemaAPath) {
          return Promise.resolve(jsonResponse({ success: true, data: cinemaA }));
        }
        if (method === 'GET' && new URL(url, 'http://localhost').pathname === offeringsAPath) {
          return Promise.resolve(pageResponse([offeringA1]));
        }
        if (method === 'GET' && url === cinemaBPath) {
          return Promise.resolve(jsonResponse({ success: true, data: cinemaB }));
        }
        if (method === 'GET' && new URL(url, 'http://localhost').pathname === offeringsBPath) {
          return new Promise<Response>((resolve) => {
            resolveCinemaBOfferings = resolve;
          });
        }
        return Promise.reject(new Error(`Unexpected URL: ${url}`));
      }),
    );

    const { router } = renderAt(`/admin/cinemas/${CINEMA_A_ID}/concessions`);
    expect(await screen.findByText('Caramel Popcorn')).toBeInTheDocument();

    await act(async () => {
      await router.navigate(`/admin/cinemas/${CINEMA_B_ID}/concessions`);
    });

    expect(
      await screen.findByRole('heading', { name: 'CTS Ha Noi · Concessions' }),
    ).toBeInTheDocument();
    // While Cinema B is loading, Cinema A's rows MUST NOT bleed into Cinema B's table!
    expect(screen.queryByText('Caramel Popcorn')).not.toBeInTheDocument();

    resolveCinemaBOfferings(pageResponse([offeringB1]));
    expect(await screen.findByText('Coca-Cola Large')).toBeInTheDocument();
    expect(screen.queryByText('Caramel Popcorn')).not.toBeInTheDocument();
  });

  it('shows read-only view for staff in scope and Cinema not found for out-of-scope 404 cinema', async () => {
    mockSession.user = staffSession;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET';
        if (method === 'GET' && url === cinemaAPath) {
          return Promise.resolve(jsonResponse({ success: true, data: cinemaA }));
        }
        if (method === 'GET' && new URL(url, 'http://localhost').pathname === offeringsAPath) {
          return Promise.resolve(pageResponse([offeringA1]));
        }
        return Promise.resolve(
          jsonResponse({ success: false, code: 'CINEMA.NOT_FOUND', message: 'Outside scope' }, 404),
        );
      }),
    );

    const { router } = renderAt(`/admin/cinemas/${CINEMA_A_ID}/concessions`);
    expect(await screen.findByText('Caramel Popcorn')).toBeInTheDocument();
    expect(screen.getByText(/Read-only view/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add offering' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View Caramel Popcorn' })).toBeInTheDocument();

    await act(async () => {
      await router.navigate(`/admin/cinemas/${CINEMA_B_ID}/concessions`);
    });
    expect(await screen.findByRole('heading', { name: 'Cinema not found' })).toBeInTheDocument();
    expect(screen.getByText(/outside your assigned scope/i)).toBeInTheDocument();
  });

  it('locks closed cinemas to read-only and maps 422 CONCESSION.CINEMA_CLOSED cleanly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET';
        if (method === 'GET' && url === cinemaAPath) {
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: { ...cinemaA, status: CinemaAdminStatus.closed },
            }),
          );
        }
        if (method === 'GET' && new URL(url, 'http://localhost').pathname === offeringsAPath)
          return Promise.resolve(pageResponse([offeringA1]));
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    renderAt(`/admin/cinemas/${CINEMA_A_ID}/concessions`);
    expect(
      await screen.findByText(/permanently closed\. Concession offerings are read-only/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add offering' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
  });

  it('locks page-1 configured items and prevents silently overwriting an off-page configured item in Add mode', async () => {
    const offPageOffering: CinemaConcession = {
      ...offeringB1,
      cinemaId: CINEMA_A_ID,
      concessionId: CONCESSION_3_ID,
      priceOverride: 0,
      effectivePrice: 0,
      active: false,
    };
    const putCalls: { url: string; body: unknown }[] = [];
    const detailChecks: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        const method = (init?.method ?? 'GET').toUpperCase();
        if (method === 'GET' && url === cinemaAPath) {
          return Promise.resolve(jsonResponse({ success: true, data: cinemaA }));
        }
        if (method === 'PUT' && url === `${offeringsAPath}/${CONCESSION_3_ID}`) {
          const body = JSON.parse(String(init?.body)) as {
            active: boolean;
            priceOverride: number | null;
          };
          putCalls.push({ url, body });
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: {
                ...offPageOffering,
                active: body.active,
                priceOverride: body.priceOverride,
                effectivePrice: body.priceOverride ?? offPageOffering.catalogPrice,
              },
            }),
          );
        }
        if (method === 'GET' && url === `${offeringsAPath}/${CONCESSION_3_ID}`) {
          detailChecks.push(url);
          return Promise.resolve(jsonResponse({ success: true, data: offPageOffering }));
        }
        if (method === 'GET' && new URL(url, 'http://localhost').pathname === offeringsAPath) {
          // Page 1 returns only offeringA1 out of 25 total offerings (offPageOffering is on page 2).
          return Promise.resolve(pageResponse([offeringA1], 1, 20, 25));
        }
        if (
          method === 'GET' &&
          new URL(url, 'http://localhost').pathname === '/api/v1/admin/concessions'
        ) {
          return Promise.resolve(pageResponse(catalogItems, 1, 5));
        }
        return Promise.reject(new Error(`Unexpected URL: ${method} ${url}`));
      }),
    );

    renderAt(`/admin/cinemas/${CINEMA_A_ID}/concessions`);
    expect(await screen.findByText('Caramel Popcorn')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add offering' }));
    const addDialog = await screen.findByRole('dialog', { name: 'Configure cinema offering' });

    // Page-1 configured item uses a disabled native radio input and offers an explicit Edit shortcut.
    const page1Radio = await within(addDialog).findByRole('radio', { name: /Caramel Popcorn/ });
    expect(page1Radio).toBeDisabled();
    expect(
      within(addDialog).getByRole('button', { name: 'Edit existing Caramel Popcorn' }),
    ).toBeInTheDocument();

    // Off-page configured item (not in current page's 20 rows) is checked via GET detail on selection.
    const offPageRadio = within(addDialog).getByRole('radio', { name: /Coca-Cola Large/ });
    expect(offPageRadio).not.toBeDisabled();
    fireEvent.click(offPageRadio);

    const warningAlert = await within(addDialog).findByRole('alert');
    expect(warningAlert).toHaveTextContent('Already configured for CTS Landmark 81');
    expect(detailChecks).toHaveLength(1);
    expect(warningAlert).toHaveTextContent(/Override · Free/);
    expect(warningAlert).toHaveTextContent(/Inactive/);

    // Add submit button MUST stay disabled so defaults cannot silently overwrite the 0 VND paused offering.
    const submitAddButton = within(addDialog).getByRole('button', { name: 'Add offering' });
    expect(submitAddButton).toBeDisabled();
    expect(putCalls).toHaveLength(0);

    // Switching to Edit loads the real existing configuration (0 VND override, Inactive) intact.
    fireEvent.click(within(addDialog).getByRole('button', { name: 'Edit existing configuration' }));
    const editDialog = await screen.findByRole('dialog', { name: 'Edit offering DR-COKE-L' });
    expect(within(editDialog).getByLabelText(/Custom cinema price/)).toHaveValue('0');
    expect(
      within(editDialog).getByRole('combobox', { name: 'Cinema availability' }),
    ).toHaveTextContent(/Inactive/);
    expect(within(editDialog).getByRole('button', { name: 'Save offering' })).toBeDisabled();

    // Updating only the override price preserves active: false.
    fireEvent.change(within(editDialog).getByLabelText(/Custom cinema price/), {
      target: { value: '25000' },
    });
    fireEvent.click(within(editDialog).getByRole('button', { name: 'Save offering' }));

    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Edit offering DR-COKE-L' }),
      ).not.toBeInTheDocument();
    });
    expect(putCalls).toEqual([
      {
        url: expect.stringContaining(`${offeringsAPath}/${CONCESSION_3_ID}`),
        body: { active: false, priceOverride: 25000 },
      },
    ]);
  });
});
