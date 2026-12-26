import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Loader2, MessageSquare, Pencil, Trash2, X } from 'lucide-react';
import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { getErrorMessage } from '@/api/errors';
import {
  getListConversationsQueryKey,
  listConversations,
  useDeleteConversation,
  useRenameConversation,
} from '@/api/generated/endpoints/ai/ai';
import type { ConversationPageResponseDataItem } from '@/api/generated/model';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';
import { ChatError } from './chat-error-notice';

const HISTORY_PAGE_SIZE = 20;
const VN_TIMEZONE = 'Asia/Ho_Chi_Minh';

function vnDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: VN_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function formatConversationDate(iso: string, now = new Date()): string {
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) return '';
  const todayKey = vnDateKey(now);
  const yesterdayKey = vnDateKey(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  const targetKey = vnDateKey(target);
  if (targetKey === todayKey) return 'Today';
  if (targetKey === yesterdayKey) return 'Yesterday';
  return `${targetKey.slice(8, 10)}/${targetKey.slice(5, 7)}`;
}

type ChatHistoryProps = {
  userId: string;
  activeId: string;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onDeleted: (id: string) => void;
};

/** In-panel list of past conversations with pagination, inline rename, and confirm-before-delete. */
export function ChatHistory({
  userId,
  activeId,
  onSelect,
  onNewChat,
  onDeleted,
}: ChatHistoryProps) {
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const listQuery = useInfiniteQuery({
    queryKey: [...getListConversationsQueryKey(), userId],
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      listConversations({ page: pageParam, limit: HISTORY_PAGE_SIZE }, { signal }),
    getNextPageParam: (lastPage) =>
      lastPage.meta.hasNextPage ? lastPage.meta.page + 1 : undefined,
    refetchOnWindowFocus: false,
  });

  const renameMutation = useRenameConversation({
    mutation: {
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: getListConversationsQueryKey() });
      },
    },
  });

  const deleteMutation = useDeleteConversation({
    mutation: {
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: getListConversationsQueryKey() });
      },
    },
  });

  const conversations: ConversationPageResponseDataItem[] =
    listQuery.data?.pages.flatMap((page) => page.data) ?? [];

  function startRename(item: ConversationPageResponseDataItem) {
    setActionError(null);
    setConfirmDeleteId(null);
    setEditingId(item.id);
    setTitleDraft(item.title);
  }

  async function submitRename(event: FormEvent, id: string) {
    event.preventDefault();
    const trimmed = titleDraft.trim();
    if (!trimmed || renameMutation.isPending) return;
    setActionError(null);
    try {
      await renameMutation.mutateAsync({ id, data: { title: trimmed } });
      setEditingId(null);
      setTitleDraft('');
    } catch (error) {
      setActionError(getErrorMessage(error));
    }
  }

  async function confirmDelete(id: string) {
    if (deleteMutation.isPending) return;
    setActionError(null);
    try {
      await deleteMutation.mutateAsync({ id });
      setConfirmDeleteId(null);
      onDeleted(id);
    } catch (error) {
      setActionError(getErrorMessage(error));
    }
  }

  function handleInlineKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      setEditingId(null);
      setConfirmDeleteId(null);
      setActionError(null);
    }
  }

  return (
    <div
      className="slim-scrollbar flex-1 overflow-y-auto overscroll-contain px-4 py-4"
      onKeyDown={handleInlineKeyDown}
    >
      <div className="mx-auto w-full max-w-3xl space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Past chats
          </h3>
          {listQuery.isFetching && !listQuery.isPending && !listQuery.isFetchingNextPage ? (
            <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-hidden="true" />
          ) : null}
        </div>

        {actionError ? (
          <p
            role="alert"
            className="rounded-xl border border-error/30 bg-error/10 px-3 py-2 text-xs text-error"
          >
            {actionError}
          </p>
        ) : null}

        {listQuery.isPending ? (
          <div aria-label="Loading chat history" aria-busy="true" className="space-y-2">
            {Array.from({ length: 4 }, (_, i) => (
              <div
                key={i}
                className="flex items-center justify-between gap-3 rounded-2xl border border-white/5 bg-surface px-3.5 py-3"
              >
                <Skeleton className="h-4 w-44" />
                <Skeleton className="h-3.5 w-12" />
              </div>
            ))}
          </div>
        ) : listQuery.isError ? (
          <ChatError error={listQuery.error} onRetry={() => void listQuery.refetch()} />
        ) : conversations.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-white/5 bg-surface px-5 py-10 text-center">
            <div className="grid size-10 place-items-center rounded-full bg-white/5 text-muted-foreground">
              <MessageSquare className="size-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">No past chats yet</p>
              <p className="text-xs text-muted-foreground">
                Start a conversation and it will appear here so you can pick up anytime.
              </p>
            </div>
            <Button type="button" size="sm" onClick={onNewChat}>
              Start a new chat
            </Button>
          </div>
        ) : (
          <>
            <ul aria-label="Chat history" className="space-y-1.5">
              {conversations.map((item) => {
                const isActive = item.id === activeId;
                const isEditing = editingId === item.id;
                const isConfirmingDelete = confirmDeleteId === item.id;

                if (isEditing) {
                  return (
                    <li
                      key={item.id}
                      className="rounded-2xl border border-primary/40 bg-surface p-2.5"
                    >
                      <form
                        onSubmit={(e) => void submitRename(e, item.id)}
                        className="flex items-center gap-1.5"
                      >
                        <Input
                          aria-label="Conversation title"
                          value={titleDraft}
                          onChange={(e) => setTitleDraft(e.target.value)}
                          maxLength={100}
                          autoFocus
                          className="h-8 flex-1 text-sm"
                        />
                        <button
                          type="submit"
                          aria-label="Save title"
                          disabled={!titleDraft.trim() || renameMutation.isPending}
                          className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40"
                        >
                          {renameMutation.isPending ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Check className="size-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          aria-label="Cancel rename"
                          disabled={renameMutation.isPending}
                          onClick={() => setEditingId(null)}
                          className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-white/10 hover:text-white"
                        >
                          <X className="size-3.5" />
                        </button>
                      </form>
                    </li>
                  );
                }

                if (isConfirmingDelete) {
                  return (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-error/35 bg-error/10 px-3.5 py-2.5"
                    >
                      <p className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                        Delete &ldquo;{item.title}&rdquo;?
                      </p>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={deleteMutation.isPending}
                          onClick={() => void confirmDelete(item.id)}
                          className="h-7 px-2.5 text-xs"
                        >
                          {deleteMutation.isPending ? 'Deleting…' : 'Delete'}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={deleteMutation.isPending}
                          onClick={() => setConfirmDeleteId(null)}
                          className="h-7 px-2.5 text-xs"
                        >
                          Cancel
                        </Button>
                      </div>
                    </li>
                  );
                }

                return (
                  <li
                    key={item.id}
                    className={cn(
                      'group flex items-center gap-1 rounded-2xl border transition-colors',
                      isActive
                        ? 'border-primary/40 bg-primary/10'
                        : 'border-white/5 bg-surface hover:border-white/10 hover:bg-surface-2',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onSelect(item.id)}
                      aria-current={isActive ? 'true' : undefined}
                      className="flex min-w-0 flex-1 items-center justify-between gap-3 px-3.5 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <span className="truncate text-sm font-medium text-foreground">
                        {item.title}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {formatConversationDate(item.updatedAt)}
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center pr-1.5">
                      <button
                        type="button"
                        aria-label={`Rename ${item.title}`}
                        onClick={() => startRename(item)}
                        className="grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-white/10 hover:text-white"
                      >
                        <Pencil className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${item.title}`}
                        onClick={() => {
                          setActionError(null);
                          setEditingId(null);
                          setConfirmDeleteId(item.id);
                        }}
                        className="grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-error/20 hover:text-error"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>

            {listQuery.hasNextPage ? (
              <div className="pt-1 text-center">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={listQuery.isFetchingNextPage}
                  onClick={() => void listQuery.fetchNextPage()}
                >
                  {listQuery.isFetchingNextPage ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                      Loading older chats…
                    </>
                  ) : (
                    'Load older chats'
                  )}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
