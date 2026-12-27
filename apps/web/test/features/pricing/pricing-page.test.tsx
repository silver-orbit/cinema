import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PriceList } from '@/api/generated/model';
import { useSession, type SessionUser } from '@/features/auth/session';
import { PricingPage } from '@/features/pricing/pricing-page';
import { i18n } from '@/i18n';
import { createTestQueryClient } from '../../render';
import {
  adminUser,
  calls,
  CINEMA_ID,
  cinemaAdmin,
  err,
  LIST_ID,
  makeList,
  page,
  stubFetch,
  type FetchMap,
} from './pricing.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const useSessionMock = vi.mocked(useSession);

const listCalls = () =>
  calls.filter(
    (c) =>
      c.method === 'GET' &&
      new URL(c.url, 'http://localhost').pathname === '/api/v1/admin/price-lists',
  );

const defaultMap = (lists: PriceList[] = [makeList()]): FetchMap => ({
  '/api/v1/admin/price-lists': () => page(lists),
  '/api/v1/admin/cinemas': () => page([cinemaAdmin]),
});

function renderPage(url = '/admin/pricing', user: SessionUser = adminUser) {
  useSessionMock.mockReturnValue({ user, status: 'authenticated' });
  const queryClient = createTestQueryClient();
  const router = createMemoryRouter([{ path: '/admin/pricing', element: <PricingPage /> }], {
    initialEntries: [url],
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

async function selectOption(trigger: HTMLElement, name: RegExp | string) {
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name }));
}

async function openActionsAndDelete(listName: string) {
  const trigger = screen.getByRole('button', { name: `Actions for ${listName}` });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
}

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PricingPage', () => {
  it('renders rows with scope, range and status', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch(
        defaultMap([
          makeList(),
          makeList({
            id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            name: 'Rap Demo holiday',
            cinemaId: CINEMA_ID,
            validFrom: '2026-12-20',
            validTo: '2026-12-31',
            active: false,
          }),
        ]),
      ),
    );
    renderPage();

    expect(await screen.findByRole('link', { name: 'Default ticket prices' })).toHaveAttribute(
      'href',
      `/admin/pricing/${LIST_ID}`,
    );
    expect(screen.getByText('Whole chain')).toBeInTheDocument();
    expect(screen.getByText('Rap Demo')).toBeInTheDocument();
    expect(screen.getByText('from 1 Jan 2026 · no end date')).toBeInTheDocument();
    expect(screen.getByText('20 Dec 2026 – 31 Dec 2026')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('Inactive')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /New price list/ })).toHaveAttribute(
      'href',
      '/admin/pricing/new',
    );
  });

  it('sends scope, cinema, active and date filters', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    const { router } = renderPage();
    await screen.findByText('Default ticket prices');

    await selectOption(screen.getByLabelText('Scope'), 'One cinema');
    await selectOption(screen.getByLabelText('Cinema'), 'Rap Demo');
    await selectOption(screen.getByLabelText('Status'), 'Inactive');
    fireEvent.change(screen.getByLabelText('In effect on'), {
      target: { value: '2026-12-25' },
    });

    await waitFor(() => {
      const params = new URLSearchParams(router.state.location.search);
      expect(params.get('scope')).toBe('cinema');
      expect(params.get('cinemaId')).toBe(CINEMA_ID);
      expect(params.get('active')).toBe('false');
      expect(params.get('date')).toBe('2026-12-25');
    });
    await waitFor(() =>
      expect(
        listCalls().some((c) => {
          const params = new URL(c.url, 'http://localhost').searchParams;
          return (
            params.get('scope') === 'cinema' &&
            params.get('cinemaId') === CINEMA_ID &&
            params.get('active') === 'false' &&
            params.get('date') === '2026-12-25'
          );
        }),
      ).toBe(true),
    );
  });

  it('resets every filter', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    const { router } = renderPage(`/admin/pricing?scope=chain&active=true&date=2026-12-25&page=2`);
    await screen.findByText('Default ticket prices');
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() =>
      expect(new URLSearchParams(router.state.location.search).toString()).toBe(''),
    );
  });

  it('clamps an out-of-range page', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        '/api/v1/admin/price-lists': () => page([makeList()], { page: 2, totalPages: 1 }),
      }),
    );
    const { router } = renderPage('/admin/pricing?page=2');
    await screen.findByText('Default ticket prices');
    await waitFor(() =>
      expect(new URLSearchParams(router.state.location.search).get('page')).toBeNull(),
    );
  });

  it('shows the empty state with a create action', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap([])));
    renderPage();
    expect(await screen.findByText('No price lists yet.')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /New price list/ })[0]).toHaveAttribute(
      'href',
      '/admin/pricing/new',
    );
  });

  it('shows an error with retry when the list fails', async () => {
    let failed = true;
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        '/api/v1/admin/price-lists': () => (failed ? err(500, 'X', 'boom') : page([makeList()])),
      }),
    );
    renderPage();
    const retry = await screen.findByRole('button', { name: 'Try again' });
    failed = false;
    fireEvent.click(retry);
    expect(await screen.findByText('Default ticket prices')).toBeInTheDocument();
  });

  it('deletes a list from the row action', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        [`DELETE /api/v1/admin/price-lists/${LIST_ID}`]: () => new Response(null, { status: 204 }),
      }),
    );
    renderPage();
    await screen.findByText('Default ticket prices');
    await openActionsAndDelete('Default ticket prices');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) => c.method === 'DELETE' && c.url === `/api/v1/admin/price-lists/${LIST_ID}`,
        ),
      ).toBe(true),
    );
  });

  it('keeps the delete dialog open with the IN_USE message', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        [`DELETE /api/v1/admin/price-lists/${LIST_ID}`]: () =>
          err(409, 'PRICE_LIST.IN_USE', 'in use'),
      }),
    );
    renderPage();
    await screen.findByText('Default ticket prices');
    await openActionsAndDelete('Default ticket prices');
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(
      await screen.findByText(/An on-sale published screening would lose a base price/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep list' })).toBeInTheDocument();
  });

  it('shows the list and its dates in Vietnamese', async () => {
    await i18n.changeLanguage('vi');
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    renderPage();

    expect(await screen.findByText('từ 01/01/2026 · không thời hạn')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Bảng giá' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Phạm vi' })).toBeInTheDocument();
  });
});
