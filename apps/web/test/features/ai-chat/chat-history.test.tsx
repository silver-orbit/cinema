import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/features/auth/session';
import { ChatSession } from '@/features/ai-chat/chat-session';
import { forgetConversations } from '@/features/ai-chat/current-conversation';
import { renderWithProviders } from '../../render';

const USER: SessionUser = {
  id: 'u-customer-1',
  email: 'an@example.com',
  fullName: 'Nguyen Van An',
  phone: null,
  dateOfBirth: null,
  role: 'customer',
  cinemaId: null,
  emailVerified: true,
  createdAt: '2026-12-01T00:00:00.000Z',
};

const CONV_1 = '11111111-1111-4111-8111-111111111111';
const CONV_2 = '22222222-2222-4222-8222-222222222222';
const CONV_3 = '33333333-3333-4333-8333-333333333333';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function pagePayload(
  items: { id: string; title: string; updatedAt: string }[],
  meta: { page?: number; totalPages?: number; hasNextPage?: boolean } = {},
) {
  const page = meta.page ?? 1;
  const totalPages = meta.totalPages ?? 1;
  return jsonResponse({
    success: true,
    data: items,
    meta: {
      total: items.length,
      page,
      limit: 20,
      totalPages,
      hasNextPage: meta.hasNextPage ?? page < totalPages,
      hasPreviousPage: page > 1,
    },
    message: 'OK',
    timestamp: new Date().toISOString(),
  });
}

afterEach(() => {
  forgetConversations();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('ChatSession history (#305)', () => {
  it('opens history inside the panel, paginates older chats, and resumes a past chat with stopped/failed notices', async () => {
    const todayIso = new Date().toISOString();
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/ai/status')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { ready: true },
            message: 'OK',
            timestamp: todayIso,
          }),
        );
      }
      if (url.includes('/ai/conversations?page=1')) {
        return Promise.resolve(
          pagePayload(
            [
              { id: CONV_1, title: 'Action movies now showing', updatedAt: todayIso },
              { id: CONV_2, title: 'Weekend ticket prices', updatedAt: '2026-12-20T10:00:00.000Z' },
            ],
            { page: 1, totalPages: 2, hasNextPage: true },
          ),
        );
      }
      if (url.includes('/ai/conversations?page=2')) {
        return Promise.resolve(
          pagePayload(
            [{ id: CONV_3, title: 'Older cinema question', updatedAt: '2026-12-10T10:00:00.000Z' }],
            {
              page: 2,
              totalPages: 2,
              hasNextPage: false,
            },
          ),
        );
      }
      if (url.includes(`/ai/conversations/${CONV_1}`)) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              id: CONV_1,
              title: 'Action movies now showing',
              updatedAt: todayIso,
              messages: [
                {
                  id: 'm1',
                  role: 'user',
                  parts: [{ type: 'text', text: 'What action movies are playing?' }],
                  status: 'completed',
                  createdAt: todayIso,
                },
                {
                  id: 'm2',
                  role: 'assistant',
                  parts: [{ type: 'text', text: 'Here are the action movies playing tonight...' }],
                  status: 'stopped',
                  createdAt: todayIso,
                },
                {
                  id: 'm3',
                  role: 'assistant',
                  parts: [{ type: 'text', text: 'Starting price lookup...' }],
                  status: 'failed',
                  createdAt: todayIso,
                },
              ],
            },
            message: 'OK',
            timestamp: todayIso,
          }),
        );
      }
      return Promise.resolve(jsonResponse({ success: true, data: {} }));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<ChatSession user={USER} controls={null} />);

    fireEvent.click(screen.getByRole('button', { name: 'Chat history' }));
    expect(await screen.findByText('Action movies now showing')).toBeInTheDocument();
    expect(screen.getByText('Today')).toBeInTheDocument();
    expect(screen.getByText('20/12')).toBeInTheDocument();

    // Load older conversations (page 2)
    fireEvent.click(screen.getByRole('button', { name: 'Load older chats' }));
    expect(await screen.findByText('Older cinema question')).toBeInTheDocument();

    // Resume a past chat and verify incomplete answer statuses are shown clearly
    fireEvent.click(screen.getByRole('button', { name: /^Action movies now showing/ }));
    expect(await screen.findByText('What action movies are playing?')).toBeInTheDocument();
    expect(screen.getByText('Answer was stopped before finishing.')).toBeInTheDocument();
    expect(screen.getByText('Answer failed before finishing.')).toBeInTheDocument();
  });

  it('shows empty state and error retry state in history', async () => {
    let attempts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('/ai/status')) {
          return Promise.resolve(
            jsonResponse({ success: true, data: { ready: true }, message: 'OK', timestamp: '' }),
          );
        }
        if (url.includes('/ai/conversations')) {
          attempts += 1;
          if (attempts === 1) {
            return Promise.resolve(
              jsonResponse({ success: false, code: 'INTERNAL', message: 'Down' }, 500),
            );
          }
          return Promise.resolve(pagePayload([]));
        }
        return Promise.resolve(jsonResponse({ success: true, data: {} }));
      }),
    );

    renderWithProviders(<ChatSession user={USER} controls={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Chat history' }));

    fireEvent.click(await screen.findByRole('button', { name: /Try again/i }));
    expect(await screen.findByText('No past chats yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start a new chat' })).toBeInTheDocument();
  });

  it('supports inline rename and requires confirmation before deleting a conversation', async () => {
    const todayIso = new Date().toISOString();
    let title = 'Action movies now showing';
    let deleted = false;

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/ai/status')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { ready: true },
            message: 'OK',
            timestamp: todayIso,
          }),
        );
      }
      if (url.includes(`/ai/conversations/${CONV_1}`) && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { title: string };
        title = body.title;
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { id: CONV_1, title, updatedAt: todayIso },
            message: 'OK',
            timestamp: todayIso,
          }),
        );
      }
      if (url.includes(`/ai/conversations/${CONV_1}`) && init?.method === 'DELETE') {
        deleted = true;
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (url.includes('/ai/conversations?')) {
        return Promise.resolve(
          pagePayload(deleted ? [] : [{ id: CONV_1, title, updatedAt: todayIso }]),
        );
      }
      return Promise.resolve(jsonResponse({ success: true, data: {} }));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<ChatSession user={USER} controls={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Chat history' }));
    expect(await screen.findByText('Action movies now showing')).toBeInTheDocument();

    // Rename inline
    fireEvent.click(screen.getByRole('button', { name: 'Rename Action movies now showing' }));
    const input = screen.getByRole('textbox', { name: 'Conversation title' });
    fireEvent.change(input, { target: { value: 'Evening sci-fi picks' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save title' }));
    expect(await screen.findByText('Evening sci-fi picks')).toBeInTheDocument();

    // Delete asks for confirmation first — DELETE is not called until confirmed
    fireEvent.click(screen.getByRole('button', { name: 'Delete Evening sci-fi picks' }));
    expect(screen.getByText(/Delete “Evening sci-fi picks”\?/)).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([, init]) => (init as RequestInit | undefined)?.method === 'DELETE',
      ),
    ).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.getByText('No past chats yet')).toBeInTheDocument());
  });
});
