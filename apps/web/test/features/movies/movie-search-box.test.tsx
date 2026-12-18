import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { Route, Routes, useParams, useSearchParams } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MovieSearchBox } from '@/features/movies/movie-search-box';
import { renderWithProviders } from '../../render';

const suggestions = [
  { id: 's1', slug: 'star-wars', title: 'Star Wars', posterUrl: null },
  { id: 's2', slug: 'stardust', title: 'Stardust', posterUrl: null },
];

function suggestResponse(data: typeof suggestions) {
  return new Response(JSON.stringify({ success: true, data, message: '', timestamp: '' }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function Probe() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  return <h1 data-testid="probe">Detail: {slug ?? params.get('q')}</h1>;
}

function Harness() {
  const [value, setValue] = useState('');
  const [, setParams] = useSearchParams();
  return (
    <MovieSearchBox
      value={value}
      onChange={setValue}
      onSubmit={(v) => setParams({ q: v.trim() })}
      onClear={() => {
        setValue('');
        setParams({});
      }}
    />
  );
}

function mockSuggest(handler?: (q: string) => Promise<Response>) {
  const fetchMock = vi.fn().mockImplementation((input: string) => {
    const url = new URL(input, 'http://localhost');
    if (url.pathname.includes('/suggest')) {
      const q = url.searchParams.get('q') ?? '';
      return handler ? handler(q) : Promise.resolve(suggestResponse(suggestions));
    }
    return Promise.resolve(suggestResponse([]));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderBox(path = '/movies') {
  return renderWithProviders(
    <Routes>
      <Route path="/movies" element={<Harness />} />
      <Route path="/movies/:slug" element={<Probe />} />
    </Routes>,
    { path },
  );
}

const input = () => screen.getByRole('combobox', { name: 'Search movies' });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('MovieSearchBox', () => {
  it('debounces typing into one suggest request with q and limit=6', async () => {
    const fetchMock = mockSuggest();
    renderBox();

    fireEvent.change(input(), { target: { value: 'st' } });
    fireEvent.change(input(), { target: { value: 'star' } });

    await screen.findByRole('option', { name: /Star Wars/ });
    const calls = fetchMock.mock.calls.map(([u]) => new URL(u as string, 'http://localhost'));
    expect(calls.filter((u) => u.searchParams.get('q') === 'star')).toHaveLength(1);
    expect(calls.every((u) => u.searchParams.get('limit') === '6')).toBe(true);
    expect(calls.some((u) => u.searchParams.get('q') === 'st')).toBe(false);
  });

  it('navigates to the slug on ArrowDown + Enter', async () => {
    mockSuggest();
    renderBox();

    fireEvent.change(input(), { target: { value: 'star' } });
    await screen.findByRole('option', { name: /Star Wars/ });

    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    expect(input()).toHaveAttribute('aria-activedescendant', expect.stringContaining('option-0'));
    fireEvent.keyDown(input(), { key: 'Enter' });

    expect(await screen.findByText('Detail: star-wars')).toBeInTheDocument();
  });

  it('selects the last suggestion on the first ArrowUp', async () => {
    mockSuggest();
    renderBox();
    fireEvent.change(input(), { target: { value: 'star' } });
    const last = await screen.findByRole('option', { name: /Stardust/ });

    fireEvent.keyDown(input(), { key: 'ArrowUp' });
    expect(input()).toHaveAttribute('aria-activedescendant', last.id);
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(await screen.findByText('Detail: stardust')).toBeInTheDocument();
  });

  it('distinguishes a suggestion failure from no matches and still allows search', async () => {
    mockSuggest(async () => new Response(null, { status: 503 }));
    const { router } = renderBox();
    fireEvent.change(input(), { target: { value: 'star' } });

    expect(await screen.findByRole('status')).toHaveTextContent('Suggestions unavailable');
    expect(screen.queryByText('No matching movies')).not.toBeInTheDocument();
    fireEvent.keyDown(input(), { key: 'Enter' });
    await waitFor(() => expect(router.state.location.search).toContain('q=star'));
  });

  it('shows only results for the latest term', async () => {
    const resolvers = new Map<string, (r: Response) => void>();
    mockSuggest(
      (q) =>
        new Promise<Response>((resolve) => {
          if (q === 'st') resolvers.set('st', resolve);
          else resolve(suggestResponse(suggestions));
        }),
    );
    renderBox();

    fireEvent.change(input(), { target: { value: 'st' } });
    // Let the 'st' debounce fire, then type ahead to 'star'.
    await waitFor(() => expect(resolvers.has('st')).toBe(true), { timeout: 1000 });
    fireEvent.change(input(), { target: { value: 'star' } });

    // The delayed 'st' response must never surface.
    await act(async () => {
      resolvers.get('st')!(
        suggestResponse([{ id: 'x', slug: 'st-x', title: 'St X', posterUrl: null }]),
      );
    });

    expect(await screen.findByRole('option', { name: /Star Wars/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /St X/ })).not.toBeInTheDocument();
  });

  it('closes on Escape and submits the typed text on Enter', async () => {
    mockSuggest();
    const { router } = renderBox();

    fireEvent.change(input(), { target: { value: 'star' } });
    await screen.findByRole('option', { name: /Star Wars/ });

    fireEvent.keyDown(input(), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    fireEvent.keyDown(input(), { key: 'Enter' });
    await waitFor(() => expect(router.state.location.search).toContain('q=star'));
  });
});
