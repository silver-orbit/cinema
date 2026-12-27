import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatWidget } from '@/features/ai-chat/chat-widget';
import { useSession, type SessionUser } from '@/features/auth/session';
import { setAppLanguage } from '@/i18n';
import { renderWithProviders } from '../../render';
import { cinema, movie, prices, showtime } from './fixtures';
import { sse, text, tool } from './sse';

vi.mock('@/features/auth/session', () => ({ useSession: vi.fn() }));

const chatMock = vi.fn<typeof fetch>();
const user = { id: 'user-1', role: 'customer', fullName: 'Nguyễn Văn An' } as SessionUser;

const savedMock = vi.fn<() => Response>();
const STORAGE_KEY = 'cva-chat:user-1';
const SAVED_ID = '7f3a29a6-b4b0-4542-a0e1-d3d46bf2e93a';

const fetchMock: typeof fetch = async (url, init) => {
  if (String(url).endsWith('/ai/status')) return ok({ ready: true });
  if (String(url).includes('/ai/conversations/')) return savedMock();
  return chatMock(url, init);
};

const ok = (data: unknown) => Response.json({ success: true, data });

function savedChat(...messages: { role: string; status?: string; parts: object[] }[]) {
  sessionStorage.setItem(STORAGE_KEY, SAVED_ID);
  const saved = messages.map((message, i) => ({ id: `saved-${i}`, ...message }));
  savedMock.mockImplementation(() => ok({ id: SAVED_ID, title: 'hi', messages: saved }));
}

const question = (content: string) => ({ role: 'user', parts: [{ type: 'text', text: content }] });
const answer = (content: string, ...parts: object[]) => ({
  role: 'assistant',
  parts: [...parts, { type: 'text', text: content }],
});

function sentBody(call = 0) {
  return JSON.parse(chatMock.mock.calls[call]![1]!.body as string);
}

function signIn(current: SessionUser | null) {
  vi.mocked(useSession).mockReturnValue({
    user: current,
    status: current ? 'authenticated' : 'unauthenticated',
  });
}

async function openChat(path = '/') {
  const view = renderWithProviders(<ChatWidget />, { path });
  fireEvent.click(screen.getByRole('button', { name: 'Open assistant' }));
  const chat = within(await screen.findByRole('region', { name: 'CVA assistant' }));
  return { ...chat, view };
}

type Chat = Awaited<ReturnType<typeof openChat>>;

function type(chat: Chat, question: string) {
  const input = chat.getByLabelText('Your question');
  fireEvent.change(input, { target: { value: question } });
  return input;
}

async function ask(question: string) {
  const chat = await openChat();
  fireEvent.keyDown(type(chat, question), { key: 'Enter' });
  return chat;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T08:00:00.000Z') });
  signIn(user);
  sessionStorage.clear();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  savedMock.mockReset();
  chatMock.mockReset();
});

describe('ChatWidget', () => {
  it('asks guests to sign in and brings them back', async () => {
    signIn(null);
    const chat = await openChat('/movies?q=dune');
    expect(chat.getByRole('link', { name: 'Sign in to chat' })).toHaveAttribute(
      'href',
      '/login?returnTo=%2Fmovies%3Fq%3Ddune',
    );
    expect(chat.queryByLabelText('Your question')).toBeNull();
  });

  it.each(['/showtimes/1/seats', '/checkout/1'])('is hidden while booking at %s', (path) => {
    renderWithProviders(<ChatWidget />, { path });
    expect(screen.queryByRole('button', { name: 'Open assistant' })).toBeNull();
  });

  it('greets by first name and shows that the service is up', async () => {
    const chat = await openChat();
    expect(chat.getByRole('heading', { name: /Hi An,/ })).toBeVisible();
    expect(await chat.findByText('Online')).toBeVisible();
  });

  it('shows the card the answer names and links it to the seats', async () => {
    const other = { ...showtime, id: 'show-2', movie: { ...showtime.movie, title: 'Coco' } };
    const items = [
      { ref: 's1', ...showtime },
      { ref: 's2', ...other },
    ];
    chatMock.mockResolvedValue(
      sse(...tool('findShowtimes', { items }), ...text('Tối nay có Inception. [s1]')),
    );
    const chat = await ask('Tối nay có phim gì?');

    expect(await chat.findByText('Tối nay có Inception.')).toBeVisible();
    expect(chat.getByRole('link', { name: 'Book Inception at 21:00, 2D IMAX' })).toHaveAttribute(
      'href',
      '/showtimes/show-1/seats',
    );
    expect(chat.queryByText('Coco')).toBeNull();
    expect(sentBody()).toEqual({ conversationId: expect.any(String), text: 'Tối nay có phim gì?' });
  });

  it('puts the times of one movie and cinema on one card', async () => {
    const later = { ...showtime, id: 'show-2', startAt: '2026-12-25T15:30:00.000Z' };
    const items = [
      { ref: 's1', ...showtime },
      { ref: 's2', ...later },
    ];
    chatMock.mockResolvedValue(sse(...tool('findShowtimes', { items }), ...text('Có [s1] [s2]')));
    const chat = await ask('Inception?');
    expect(await chat.findByRole('link', { name: /at 22:30/ })).toBeVisible();
    expect(chat.getAllByRole('link', { name: 'Inception' })).toHaveLength(1);
  });

  it.each([
    [
      'can no longer be booked',
      { orderCreationDeadline: '2026-12-25T08:00:00.000Z' },
      /not available/,
    ],
    ['opens later', { salesOpenAt: '2026-12-25T10:00:00.000Z' }, /Opens 25\/12\/2026 17:00/],
    ['has no opening time', { salesOpenAt: null }, /Not on sale yet/],
  ])('does not link a screening that %s', async (_case, change, reason) => {
    const items = [{ ref: 's1', ...showtime, ...change }];
    chatMock.mockResolvedValue(sse(...tool('findShowtimes', { items }), ...text('Hết [s1]')));
    const chat = await ask('Inception?');
    expect(await chat.findByText('21:00')).toBeVisible();
    expect(chat.getByText(reason)).toBeInTheDocument();
    expect(chat.queryByRole('link', { name: /Book/ })).toBeNull();
  });

  it('still links a screening that started a few minutes ago', async () => {
    const started = { startAt: '2026-12-25T07:58:00.000Z' };
    const items = [
      { ref: 's1', ...showtime, ...started, orderCreationDeadline: '2026-12-25T08:03:00.000Z' },
    ];
    chatMock.mockResolvedValue(sse(...tool('findShowtimes', { items }), ...text('Còn kịp [s1]')));
    const chat = await ask('Inception?');
    expect(await chat.findByRole('link', { name: /^Book Inception at 14:58/ })).toBeVisible();
  });

  it('shows movie and price cards', async () => {
    chatMock.mockResolvedValue(
      sse(
        ...tool('findMovies', { items: [{ ref: 'm1', ...movie }] }),
        ...tool('getPrices', { items: [{ ref: 'p1', ...prices }] }),
        ...text('Đây nhé [m1] [p1]'),
      ),
    );
    const chat = await ask('Giá vé?');
    expect(await chat.findByText('85.000 ₫')).toBeVisible();
    expect(chat.getByRole('link', { name: /148 min/ })).toHaveAttribute(
      'href',
      '/movies/inception',
    );
  });

  it('does not repeat a screening that has a price card', async () => {
    chatMock.mockResolvedValue(
      sse(
        ...tool('findShowtimes', { items: [{ ref: 's1', ...showtime }] }),
        ...tool('getPrices', { items: [{ ref: 'p1', ...prices }] }),
        ...text('Đây nhé [s1] [p1]'),
      ),
    );
    const chat = await ask('Giá vé?');
    expect(await chat.findByRole('link', { name: 'Choose seats' })).toBeVisible();
    expect(chat.queryByRole('link', { name: /^Book/ })).toBeNull();
  });

  it('drops a ref the model made up', async () => {
    chatMock.mockResolvedValue(sse(...text('Có suất này [s9]')));
    const chat = await ask('hi');
    expect(await chat.findByText('Có suất này')).toBeVisible();
    expect(chat.queryByText(/s9/)).toBeNull();
  });

  it('folds the work into one line with its failures inside', async () => {
    chatMock.mockResolvedValue(
      sse(
        {
          type: 'tool-input-available',
          toolCallId: '1',
          toolName: 'getPrices',
          input: { title: 'Dune', englishTitle: 'Dune' },
        },
        { type: 'tool-output-error', toolCallId: '1', errorText: 'down' },
        ...text('Chưa xem được giá.'),
      ),
    );
    const chat = await ask('Giá vé?');
    expect(await chat.findByText('Looked up 1 thing')).toBeVisible();
    fireEvent.click(chat.getByText('Looked up 1 thing'));
    expect(chat.getByText('failed')).toBeInTheDocument();
    expect(chat.getByText('Dune')).toBeInTheDocument();
  });

  it('renders markup in an answer as plain text', async () => {
    chatMock.mockResolvedValue(sse(...text('<img src=x onerror=alert(1)>')));
    const chat = await ask('hi');
    expect(await chat.findByText('<img src=x onerror=alert(1)>')).toBeVisible();
  });

  it.each([
    ['42', 'Please wait 42 seconds before asking again.'],
    ['70000', 'You have reached the question limit. Please try again in 20 hours.'],
  ])('explains a limit that ends in %s seconds', async (seconds, message) => {
    chatMock.mockResolvedValue(
      new Response('{}', { status: 429, headers: { 'Retry-After': seconds } }),
    );
    const chat = await ask('hi');
    expect(await chat.findByText(message)).toBeVisible();
  });

  it('retries after the service woke up', async () => {
    chatMock.mockResolvedValueOnce(new Response('{}', { status: 503 }));
    const chat = await ask('hi');
    expect(await chat.findByText(/not available right now/)).toBeVisible();

    chatMock.mockResolvedValueOnce(sse(...text('Chào bạn')));
    fireEvent.click(chat.getByRole('button', { name: 'Try again' }));
    expect(await chat.findByText('Chào bạn')).toBeVisible();
  });

  it('stops an answer in progress', async () => {
    let signal: AbortSignal | null | undefined;
    chatMock.mockImplementation((_url, init) => {
      signal = init?.signal;
      return new Promise(() => {});
    });
    const chat = await ask('hi');
    fireEvent.click(await chat.findByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(signal?.aborted).toBe(true));
  });

  it('sends a tapped suggestion in the same conversation', async () => {
    chatMock.mockResolvedValueOnce(
      sse(...text('Có hai phim. [? Giá vé Coco] [? Coco nói về gì?]')),
    );
    const chat = await ask('Tối nay?');
    chatMock.mockResolvedValueOnce(sse(...text('85.000đ')));

    fireEvent.click(await chat.findByRole('button', { name: 'Giá vé Coco' }));

    expect(await chat.findByText('85.000đ')).toBeVisible();
    expect(chat.queryByRole('button', { name: 'Coco nói về gì?' })).toBeNull();
    expect(sentBody(1)).toEqual({ ...sentBody(0), text: 'Giá vé Coco' });
  });

  it('leaves out a suggestion that the customer already asked', async () => {
    chatMock.mockResolvedValue(
      sse(...text('Mai có hai suất. [? suất Coco ngày mai] [? Giá vé Coco]')),
    );
    const chat = await ask('Suất Coco ngày mai?');
    expect(await chat.findByRole('button', { name: 'Giá vé Coco' })).toBeVisible();
    expect(chat.queryByRole('button', { name: 'suất Coco ngày mai' })).toBeNull();
  });

  it('copies the answer without refs and suggestions', async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    chatMock.mockResolvedValue(sse(...text('Có một suất. [s1] [? Giá vé]')));
    const chat = await ask('hi');
    fireEvent.click(await chat.findByRole('button', { name: 'Copy answer' }));
    expect(writeText).toHaveBeenCalledWith('Có một suất.');
    expect(await chat.findByRole('button', { name: 'Copied' })).toBeVisible();
  });

  it('asks the same question again and replaces the answer', async () => {
    chatMock.mockResolvedValueOnce(sse(...text('Lần một')));
    const chat = await ask('hi');
    chatMock.mockResolvedValueOnce(sse(...text('Lần hai')));
    fireEvent.click(await chat.findByRole('button', { name: 'Ask again' }));
    expect(await chat.findByText('Lần hai')).toBeVisible();
    expect(chat.queryByText('Lần một')).toBeNull();
    expect(sentBody(1)).toEqual(sentBody(0));
  });

  it('adds the card of a movie that the answer names without a ref', async () => {
    const titles = ['Coco', 'Inside Out', 'Inside Out 2', 'Dune'];
    const items = titles.map((title, i) => ({ ...movie, ref: `m${i + 1}`, id: `m-${i}`, title }));
    chatMock.mockResolvedValue(
      sse(...tool('findMovies', { items }), ...text('Có Coco và Inside Out 2 nhé. [m1]')),
    );
    const chat = await ask('Phim gia đình?');
    expect(await chat.findByText('Inside Out 2')).toBeVisible();
    expect(chat.getAllByText('Coco')).toHaveLength(1);
    expect(chat.queryByText('Inside Out')).toBeNull();
    expect(chat.queryByText('Dune')).toBeNull();
  });

  it('adds the screening that the answer points to without a ref', async () => {
    const coco = { ...showtime, id: 'show-2', movie: { ...showtime.movie, title: 'Coco' } };
    const items = [
      { ref: 's1', ...showtime },
      { ref: 's2', ...coco },
    ];
    chatMock.mockResolvedValue(
      sse(...tool('findShowtimes', { items }), ...text('Mở thẻ suất Inception để chọn ghế nhé.')),
    );
    const chat = await ask('Đặt Inception đi');
    expect(await chat.findByRole('link', { name: /^Book Inception/ })).toBeVisible();
    expect(chat.queryByRole('link', { name: /^Book Coco/ })).toBeNull();
  });

  it('shows a whole list for one ref, folds it and repeats no card', async () => {
    const items = Array.from({ length: 8 }, (_, i) => ({
      ...movie,
      ref: `m${i + 1}`,
      id: `m-${i}`,
      title: `Movie ${i + 1}`,
    }));
    chatMock.mockResolvedValue(
      sse(...tool('findMovies', { items, listRef: 'l1' }), ...text('Hay nhất [m2]. Còn lại [l1]')),
    );
    const chat = await ask('Phim?');
    expect(await chat.findByText('Movie 7')).toBeVisible();
    expect(chat.queryByText('Movie 8')).toBeNull();
    fireEvent.click(chat.getByRole('button', { name: 'Show all 7' }));
    expect(chat.getByText('Movie 8')).toBeVisible();
    expect(chat.getAllByText('Movie 2')).toHaveLength(1);
  });

  it('writes a new line with Shift+Enter and waits for the input method', async () => {
    const chat = await openChat();
    const input = type(chat, 'xin chào');
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(chatMock).not.toHaveBeenCalled();
  });

  it('closes with Escape and keeps the conversation', async () => {
    chatMock.mockResolvedValue(sse(...text('Chào bạn')));
    const chat = await ask('hi');
    await chat.findByText('Chào bạn');
    fireEvent.keyDown(chat.getByLabelText('Your question'), { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'CVA assistant' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open assistant' }));
    expect(screen.getByText('Chào bạn')).toBeVisible();
  });

  it('opens the same conversation after a reload', async () => {
    chatMock.mockResolvedValue(sse(...text('Chào bạn')));
    const first = await ask('hi');
    await first.findByRole('button', { name: 'Copy answer' });
    const { conversationId } = sentBody();
    first.view.unmount();
    expect(sessionStorage.getItem(STORAGE_KEY)).toBe(conversationId);

    savedChat(question('hi'), answer('Chào bạn lần nữa'));
    const second = await openChat();
    expect(await second.findByText('Chào bạn lần nữa')).toBeVisible();
  });

  it('draws the cards of a saved answer and continues that conversation', async () => {
    const found = {
      type: 'tool-findShowtimes',
      toolCallId: '1',
      state: 'output-available',
      input: {},
      output: { items: [{ ref: 's1', ...showtime }] },
    };
    savedChat(question('Tối nay?'), answer('Có Inception. [s1]', found));
    chatMock.mockResolvedValue(sse(...text('85.000đ')));
    const chat = await openChat();
    expect(await chat.findByRole('link', { name: /^Book Inception/ })).toBeVisible();

    fireEvent.keyDown(type(chat, 'Giá?'), { key: 'Enter' });
    expect(await chat.findByText('85.000đ')).toBeVisible();
    expect(sentBody()).toEqual({ conversationId: SAVED_ID, text: 'Giá?' });
  });

  it('offers to ask again when a saved question got no answer', async () => {
    savedChat(question('hi'), { role: 'assistant', status: 'failed', parts: [] });
    chatMock.mockResolvedValue(sse(...text('Chào bạn')));
    const chat = await openChat();
    fireEvent.click(await chat.findByRole('button', { name: 'Try again' }));
    expect(await chat.findByText('Chào bạn')).toBeVisible();
    expect(sentBody().text).toBe('hi');
  });

  it('starts over when the saved conversation was deleted', async () => {
    savedChat();
    savedMock.mockImplementation(() => new Response('{}', { status: 404 }));
    const chat = await openChat();
    expect(await chat.findByRole('heading', { name: /Hi An,/ })).toBeVisible();
  });

  it('can load a saved conversation again after an error', async () => {
    savedChat(question('hi'), answer('Chào bạn'));
    savedMock.mockImplementationOnce(() => new Response('{}', { status: 503 }));
    const chat = await openChat();
    fireEvent.click(await chat.findByRole('button', { name: 'Try again' }));
    expect(await chat.findByText('Chào bạn')).toBeVisible();
  });

  it('starts a new conversation', async () => {
    savedChat(question('hi'), answer('Chào bạn'));
    chatMock.mockResolvedValue(sse(...text('Có')));
    const chat = await openChat();
    await chat.findByText('Chào bạn');
    fireEvent.click(chat.getByRole('button', { name: 'New chat' }));
    expect(chat.queryByText('Chào bạn')).toBeNull();
    fireEvent.click(chat.getByRole('button', { name: 'Có những rạp nào?' }));
    expect(await chat.findByText('Có')).toBeVisible();
    expect(sentBody().conversationId).not.toBe(SAVED_ID);
  });

  it('closes and forgets the conversation after sign-out', async () => {
    savedChat(question('hi'), answer('Chào bạn'));
    const chat = await openChat();
    await chat.findByText('Chào bạn');
    signIn(null);
    await act(() => chat.view.router.navigate('/movies'));
    expect(screen.queryByRole('region', { name: 'CVA assistant' })).toBeNull();
    expect(sessionStorage).toHaveLength(0);
  });

  it('never shows the conversation of one account to the next', async () => {
    savedChat(question('hi'), answer('Bí mật của An'));
    const chat = await openChat();
    await chat.findByText('Bí mật của An');
    signIn({ ...user, id: 'user-2', fullName: 'Trần Bình' });
    await act(() => chat.view.router.navigate('/movies'));
    fireEvent.click(screen.getByRole('button', { name: 'Open assistant' }));
    expect(await chat.findByRole('heading', { name: /Hi Bình,/ })).toBeVisible();
    expect(screen.queryByText('Bí mật của An')).toBeNull();
  });

  it('survives a tool the model made up', async () => {
    const madeUp = { toolCallId: '1', toolName: 'bookTicket', input: {} };
    chatMock.mockResolvedValue(
      sse({ type: 'tool-input-available', ...madeUp }, ...text('Mình không đặt vé được.')),
    );
    const chat = await ask('Đặt vé đi');
    expect(await chat.findByText('Mình không đặt vé được.')).toBeVisible();
  });

  it('can leave a conversation that does not load', async () => {
    savedChat();
    savedMock.mockImplementation(() => new Response('{}', { status: 500 }));
    const chat = await openChat();
    await chat.findByRole('button', { name: 'Try again' });
    fireEvent.click(chat.getByRole('button', { name: 'New chat' }));
    expect(chat.getByRole('heading', { name: /Hi An,/ })).toBeVisible();
  });

  it('moves the focus into the panel and back to the button', async () => {
    const chat = await openChat();
    const input = chat.getByLabelText('Your question');
    await waitFor(() => expect(input).toHaveFocus());
    fireEvent.keyDown(input, { key: 'Escape', isComposing: true });
    expect(input).toHaveFocus();
    fireEvent.keyDown(input, { key: 'Escape' });
    const launcher = screen.getByRole('button', { name: 'Open assistant' });
    expect(launcher).toHaveFocus();
    fireEvent.click(launcher);
    expect(input).toHaveFocus();
  });

  it('closes for good when booking starts', async () => {
    const chat = await openChat();
    await act(() => chat.view.router.navigate('/showtimes/1/seats'));
    expect(screen.queryByRole('region', { name: 'CVA assistant' })).toBeNull();
    await act(() => chat.view.router.navigate('/movies'));
    expect(screen.queryByRole('region', { name: 'CVA assistant' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Open assistant' })).toBeVisible();
  });

  it('gives way to the page it links to on a phone', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    signIn(null);
    const chat = await openChat();
    fireEvent.click(chat.getByRole('link', { name: 'Sign in to chat' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'CVA assistant' })).toBeNull());
  });

  it('keeps the page usable when storage is blocked', async () => {
    vi.stubGlobal('sessionStorage', undefined);
    signIn(null);
    const chat = await openChat();
    expect(chat.getByRole('link', { name: 'Sign in to chat' })).toBeVisible();
  });

  it('links a cinema card to its page', async () => {
    chatMock.mockResolvedValue(
      sse(...tool('findCinemas', { items: [{ ref: 'c1', ...cinema }] }), ...text('Đây [c1]')),
    );
    const chat = await ask('Rạp nào?');
    expect(await chat.findByRole('link', { name: /Cinova Sài Gòn/ })).toHaveAttribute(
      'href',
      '/cinemas/cinova-saigon',
    );
  });

  describe('chat history', () => {
    const page = (...titles: string[]) =>
      Response.json({
        success: true,
        data: titles.map((title, i) => ({
          id: i === 0 ? SAVED_ID : `other-${i}`,
          title,
          updatedAt: '2026-12-25T07:00:00.000Z',
        })),
        meta: { page: 1, limit: 20, total: titles.length, totalPages: 1, hasNextPage: false },
      });
    const listMock = vi.fn<() => Response>();
    const toggle = (chat: Chat) =>
      fireEvent.click(chat.getByRole('button', { name: 'Chat history' }));

    beforeEach(() => {
      listMock.mockReset().mockImplementation(() => page('Old chat', 'Another chat'));
      const withList: typeof fetch = async (url, init) =>
        String(url).includes('/ai/conversations?') ? listMock() : fetchMock(url, init);
      vi.stubGlobal('fetch', withList);
    });

    it('keeps a new chat and the draft when the list is opened and closed', async () => {
      chatMock.mockResolvedValue(sse(...text('Có hai phim.')));
      const chat = await ask('Tối nay có gì?');
      await chat.findByText('Có hai phim.');
      type(chat, 'Còn ngày mai');

      toggle(chat);
      expect(await chat.findByText('Another chat')).toBeVisible();
      expect(chat.getByText('Có hai phim.')).not.toBeVisible();

      toggle(chat);
      expect(chat.getByText('Có hai phim.')).toBeVisible();
      expect(chat.getByLabelText('Your question')).toHaveValue('Còn ngày mai');
      expect(chat.getByLabelText('Your question')).toHaveFocus();
    });

    it.each([
      ['closing the list', toggle],
      [
        'choosing the same chat',
        (chat: Chat) => fireEvent.click(chat.getByRole('button', { name: /^Old chat/ })),
      ],
    ])('keeps a follow-up on an old chat after %s', async (_case, goBack) => {
      savedChat(question('Câu cũ'), answer('Trả lời cũ'));
      chatMock.mockResolvedValue(sse(...text('Trả lời mới')));
      const chat = await openChat();
      await chat.findByText('Trả lời cũ');
      fireEvent.keyDown(type(chat, 'Câu mới'), { key: 'Enter' });
      await chat.findByText('Trả lời mới');

      toggle(chat);
      await chat.findByText('Another chat');
      goBack(chat);

      expect(chat.getByText('Trả lời mới')).toBeVisible();
    });

    it('reads the list again after a new answer', async () => {
      chatMock.mockResolvedValue(sse(...text('Có hai phim.')));
      const chat = await openChat();
      toggle(chat);
      await chat.findByText('Another chat');
      toggle(chat);
      listMock.mockImplementation(() => page('Tối nay có gì?', 'Another chat'));
      fireEvent.keyDown(type(chat, 'Tối nay có gì?'), { key: 'Enter' });
      await chat.findByText('Có hai phim.');

      toggle(chat);
      const list = within(chat.getByRole('list', { name: 'Chat history' }));
      expect(await list.findByText('Tối nay có gì?')).toBeVisible();
    });

    it('uses Escape to stop renaming first, then to close the panel', async () => {
      const chat = await openChat();
      toggle(chat);
      fireEvent.click(await chat.findByRole('button', { name: 'Rename Old chat' }));
      fireEvent.keyDown(chat.getByLabelText('Conversation title'), { key: 'Escape' });
      expect(chat.queryByLabelText('Conversation title')).toBeNull();

      fireEvent.keyDown(chat.getByText('Old chat'), { key: 'Escape' });
      expect(screen.queryByRole('region', { name: 'CVA assistant' })).toBeNull();
    });

    it('shows why a chat could not be deleted and keeps it', async () => {
      savedMock.mockImplementation(() =>
        Response.json({ success: false, code: 'INTERNAL', message: 'Down' }, { status: 500 }),
      );
      const chat = await openChat();
      toggle(chat);
      fireEvent.click(await chat.findByRole('button', { name: 'Delete Another chat' }));
      fireEvent.click(chat.getByRole('button', { name: 'Delete' }));
      expect(await chat.findByRole('alert')).toBeVisible();
      expect(chat.getByText(/Delete .Another chat.\?/)).toBeVisible();
    });
  });

  it('gives one notice for a failed answer without text', async () => {
    savedChat(question('Câu cũ'), { role: 'assistant', status: 'failed', parts: [] });
    const chat = await openChat();
    expect(await chat.findByText('This question has no answer yet.')).toBeVisible();
    expect(chat.queryByText('Answer failed before finishing.')).toBeNull();
  });
});

it('greets the customer in Vietnamese', async () => {
  await setAppLanguage('vi');
  renderWithProviders(<ChatWidget />);
  fireEvent.click(screen.getByRole('button', { name: 'Mở trợ lý' }));

  const chat = within(await screen.findByRole('region', { name: 'Trợ lý CVA' }));
  expect(
    await chat.findByRole('heading', { name: 'Chào An, bạn muốn xem phim gì?' }),
  ).toBeInTheDocument();
  expect(chat.getByLabelText('Câu hỏi của bạn')).toBeInTheDocument();
});
